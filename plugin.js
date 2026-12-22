// Cuentas de Manga — Plugin de Kino (QuickJS ES module)
// Sin dependencias de Node ni de navegador: solo usa kino.*
// Seguridad: ninguna cookie, token ni credencial se muestra en pantalla,
// se escribe en logs ni se devuelve por la puerta mangaAccounts.

const STORAGE_KEYS = {
  INDEX: "accounts_index_v1",
  SESSION_PREFIX: "session_v1:",
};

const STATUS = {
  DISCONNECTED: "disconnected",
  CONNECTED: "connected",
  NEEDS_VERIFICATION: "needs_verification",
  NEEDS_LOGIN: "needs_login",
  SITE_ERROR: "site_error",
};

const AUTH_HOST = "olympusxyz.com";
const APP_HOST = "zonaolympus.unlimitedcalculators.com";
const ALLOWED_HOSTS = [
  AUTH_HOST,
  APP_HOST,
  "challenges.cloudflare.com",
  "media.ikigaimangas.cloud",
];

const DEFAULT_RATE_DELAY_MS = 280;
let _lastRequestAt = 0;

// ---------------------------------------------------------------------------
// Idioma (español de Bogotá con tuteo / inglés en-US)
// ---------------------------------------------------------------------------

function isEnglish(ctxLang) {
  const raw = ctxLang || (typeof kino !== "undefined" && kino.lang) || "es";
  return String(raw).toLowerCase().startsWith("en");
}

function tr(es, en, ctxLang) {
  return isEnglish(ctxLang) ? en : es;
}

function statusLabel(status, lang) {
  switch (status) {
    case STATUS.CONNECTED:
      return tr("Conectada", "Connected", lang);
    case STATUS.NEEDS_VERIFICATION:
      return tr("Necesita verificación", "Needs verification", lang);
    case STATUS.NEEDS_LOGIN:
      return tr("Necesita iniciar sesión", "Needs sign-in", lang);
    case STATUS.SITE_ERROR:
      return tr("Error del sitio", "Site error", lang);
    default:
      return tr("Sin conectar", "Not connected", lang);
  }
}

function statusColor(status) {
  switch (status) {
    case STATUS.CONNECTED:
      return "success";
    case STATUS.NEEDS_VERIFICATION:
      return "warning";
    case STATUS.NEEDS_LOGIN:
    case STATUS.SITE_ERROR:
      return "error";
    default:
      return "muted";
  }
}

function statusIcon(status) {
  switch (status) {
    case STATUS.CONNECTED:
      return "check";
    case STATUS.NEEDS_VERIFICATION:
      return "warning";
    case STATUS.NEEDS_LOGIN:
      return "lock";
    case STATUS.SITE_ERROR:
      return "error";
    default:
      return "person";
  }
}

function formatShortDate(iso, lang) {
  if (!iso) return tr("Sin validar", "Not validated", lang);
  const s = String(iso);
  if (s.length >= 16) return s.slice(0, 16).replace("T", " ");
  return s;
}

// ---------------------------------------------------------------------------
// Utilidades seguras (sin exposición de credenciales)
// ---------------------------------------------------------------------------

function safeNowIso() {
  return new Date().toISOString();
}

function makeAccountId(siteId) {
  const rand = Math.floor(Math.random() * 1e9).toString(36);
  return siteId + "_" + Date.now().toString(36) + "_" + rand;
}

function headerGet(headers, name) {
  if (!headers) return "";
  const target = name.toLowerCase();
  if (typeof headers.get === "function") {
    return String(headers.get(name) || headers.get(target) || "");
  }
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return String(headers[keys[i]] || "");
    }
  }
  return "";
}

function redactText(value) {
  if (!value) return "";
  return String(value)
    .replace(/nuxt-session=[^;\s"']+/gi, "nuxt-session=[redacted]")
    .replace(/cf_clearance=[^;\s"']+/gi, "cf_clearance=[redacted]")
    .replace(/cookie:\s*[^\r\n]+/gi, "cookie: [redacted]")
    .slice(0, 180);
}

function parseCookieHeader(rawHeader) {
  const out = {};
  if (!rawHeader || typeof rawHeader !== "string") return out;
  const cleaned = rawHeader.replace(/^\s*cookie:\s*/i, "").trim();
  const parts = cleaned.split(";");
  for (let i = 0; i < parts.length; i++) {
    const piece = parts[i].trim();
    if (!piece) continue;
    const eq = piece.indexOf("=");
    if (eq <= 0) continue;
    const key = piece.slice(0, eq).trim();
    const val = piece.slice(eq + 1).trim();
    if (!key || !val) continue;
    if (key.length > 128 || val.length > 4096) continue;
    out[key] = val;
  }
  return out;
}

function serializeCookies(cookieMap) {
  if (!cookieMap || typeof cookieMap !== "object") return "";
  const pairs = [];
  const keys = Object.keys(cookieMap);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = cookieMap[k];
    if (k && v) pairs.push(k + "=" + v);
  }
  return pairs.join("; ");
}

function extractCookiesFromVisualResult(result, adapter) {
  const byHost = {};
  for (let i = 0; i < adapter.cookieHosts.length; i++) {
    byHost[adapter.cookieHosts[i]] = {};
  }
  if (!result || !result.cookies) return byHost;

  const cookies = result.cookies;
  if (Array.isArray(cookies)) {
    for (let i = 0; i < cookies.length; i++) {
      const c = cookies[i];
      if (!c || !c.name || !c.value) continue;
      if (adapter.cookieNames.indexOf(c.name) === -1) continue;
      const dom = String(c.domain || "").replace(/^\./, "").toLowerCase();
      if (dom && byHost[dom]) {
        byHost[dom][c.name] = String(c.value);
      } else {
        for (let h = 0; h < adapter.cookieHosts.length; h++) {
          byHost[adapter.cookieHosts[h]][c.name] = String(c.value);
        }
      }
    }
  } else if (typeof cookies === "object") {
    const keys = Object.keys(cookies);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = cookies[k];
      if (!v || adapter.cookieNames.indexOf(k) === -1) continue;
      for (let h = 0; h < adapter.cookieHosts.length; h++) {
        byHost[adapter.cookieHosts[h]][k] = String(v);
      }
    }
  }
  return byHost;
}

function sessionHasAuthCookie(session, adapter) {
  if (!session || !session.cookiesByHost) return false;
  const hosts = Object.keys(session.cookiesByHost);
  for (let i = 0; i < hosts.length; i++) {
    const jar = session.cookiesByHost[hosts[i]];
    if (jar && typeof jar[adapter.authCookieName] === "string" && jar[adapter.authCookieName].length > 0) {
      return true;
    }
  }
  return false;
}

function cookieHeaderForHost(session, host) {
  if (!session || !session.cookiesByHost) return "";
  const exact = session.cookiesByHost[host] || {};
  const merged = {};
  const keys = Object.keys(exact);
  for (let i = 0; i < keys.length; i++) merged[keys[i]] = exact[keys[i]];

  // Si cf_clearance llegó en el host de login, compartirlo solo si el host actual no tiene uno propio.
  if (!merged.cf_clearance) {
    const allHosts = Object.keys(session.cookiesByHost);
    for (let i = 0; i < allHosts.length; i++) {
      const candidate = session.cookiesByHost[allHosts[i]];
      if (candidate && candidate.cf_clearance) {
        merged.cf_clearance = candidate.cf_clearance;
        break;
      }
    }
  }
  return serializeCookies(merged);
}

// ---------------------------------------------------------------------------
// Almacén local separado: metadatos visibles vs. sesiones privadas
// ---------------------------------------------------------------------------

async function readAccountsIndex() {
  const raw = await kino.storage.get(STORAGE_KEYS.INDEX);
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch (_err) {
    return [];
  }
}

async function writeAccountsIndex(list) {
  const safeList = list.map((acc) => ({
    id: String(acc.id),
    siteId: String(acc.siteId),
    displayName: String(acc.displayName || ""),
    status: String(acc.status || STATUS.DISCONNECTED),
    lastValidatedAt: acc.lastValidatedAt ? String(acc.lastValidatedAt) : null,
    lastErrorCode: acc.lastErrorCode ? String(acc.lastErrorCode) : null,
    source: acc.source === "manual_fallback" ? "manual_fallback" : "visual_browser",
  }));
  await kino.storage.set(STORAGE_KEYS.INDEX, JSON.stringify(safeList));
  return safeList;
}

async function readSession(accountId) {
  const raw = await kino.storage.get(STORAGE_KEYS.SESSION_PREFIX + accountId);
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object" || !parsed.cookiesByHost) return null;
    return parsed;
  } catch (_err) {
    return null;
  }
}

async function writeSession(accountId, session) {
  const payload = {
    cookiesByHost: session.cookiesByHost || {},
    updatedAt: safeNowIso(),
    ssoSyncedAt: session.ssoSyncedAt || null,
  };
  await kino.storage.set(STORAGE_KEYS.SESSION_PREFIX + accountId, JSON.stringify(payload));
}

async function deleteAccountRecords(accountId) {
  const index = await readAccountsIndex();
  const next = index.filter((a) => a.id !== accountId);
  await writeAccountsIndex(next);
  if (typeof kino.storage.remove === "function") {
    await kino.storage.remove(STORAGE_KEYS.SESSION_PREFIX + accountId);
  } else {
    await kino.storage.set(STORAGE_KEYS.SESSION_PREFIX + accountId, "");
  }
  return next;
}

async function upsertAccountMeta(meta) {
  const index = await readAccountsIndex();
  let found = false;
  const next = index.map((item) => {
    if (item.id === meta.id) {
      found = true;
      return Object.assign({}, item, meta);
    }
    return item;
  });
  if (!found) next.push(meta);
  await writeAccountsIndex(next);
  return next;
}

// ---------------------------------------------------------------------------
// Cliente HTTP endurecido (sobre kino.fetch)
// ---------------------------------------------------------------------------

function extractHost(url) {
  const m = /^https:\/\/([^/:?#]+)/i.exec(String(url));
  return m ? m[1].toLowerCase() : "";
}

async function politeRateLimit() {
  const now = Date.now();
  const wait = DEFAULT_RATE_DELAY_MS - (now - _lastRequestAt);
  if (wait > 0 && wait <= DEFAULT_RATE_DELAY_MS) {
    await kino.sleep(wait);
  }
  _lastRequestAt = Date.now();
}

function isCloudflareChallenge(status, headers, bodyText) {
  const mitigated = headerGet(headers, "cf-mitigated").toLowerCase();
  if (mitigated.indexOf("challenge") !== -1) return true;
  if (status !== 403 && status !== 503 && status !== 429) return false;
  const server = headerGet(headers, "server").toLowerCase();
  const text = String(bodyText || "").toLowerCase();
  const hasCfMarker =
    server.indexOf("cloudflare") !== -1 ||
    text.indexOf("cf-browser-verification") !== -1 ||
    text.indexOf("cdn-cgi/challenge-platform") !== -1 ||
    text.indexOf("challenges.cloudflare.com/turnstile") !== -1;
  const hasChallengeCopy =
    text.indexOf("just a moment") !== -1 ||
    text.indexOf("checking your browser") !== -1 ||
    text.indexOf("attention required") !== -1 ||
    text.indexOf("enable javascript and cookies") !== -1;
  return hasCfMarker && hasChallengeCopy;
}

function classifyHttpFailure(status, headers, bodyText) {
  if (isCloudflareChallenge(status, headers, bodyText)) {
    return { status: STATUS.NEEDS_VERIFICATION, code: "cloudflare_challenge" };
  }
  if (status === 401) {
    return { status: STATUS.NEEDS_LOGIN, code: "auth_required" };
  }
  if (status === 429) {
    return { status: STATUS.SITE_ERROR, code: "rate_limited" };
  }
  if (status === 403) {
    // 403 sin desafío de Cloudflare suele indicar sesión inválida o bloqueada.
    return { status: STATUS.NEEDS_LOGIN, code: "session_rejected" };
  }
  if (status >= 500 || status === 0) {
    return { status: STATUS.SITE_ERROR, code: "site_unavailable" };
  }
  return { status: STATUS.SITE_ERROR, code: "unexpected_status" };
}

async function fetchForAccount(url, opts) {
  const options = opts || {};
  const method = String(options.method || "GET").toUpperCase();
  const host = extractHost(url);
  if (!host || ALLOWED_HOSTS.indexOf(host) === -1) {
    return { ok: false, httpStatus: 0, status: STATUS.SITE_ERROR, code: "disallowed_host", data: null };
  }
  if (method !== "GET" && method !== "HEAD" && options.confirmWrite !== true) {
    return { ok: false, httpStatus: 0, status: STATUS.SITE_ERROR, code: "write_guard", data: null };
  }

  const cookieHeader = cookieHeaderForHost(options.session, host);
  const headers = {
    accept: options.accept || "application/json",
    "accept-language": "es-CO,es;q=0.9,en;q=0.7",
  };
  if (cookieHeader) headers.cookie = cookieHeader;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.origin) headers.origin = options.origin;
  if (options.referer) headers.referer = options.referer;

  const idempotent = method === "GET" || method === "HEAD";
  const maxAttempts = idempotent ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await politeRateLimit();
    let resp;
    try {
      resp = await kino.fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        timeout: options.timeoutMs || 12000,
      });
    } catch (_networkErr) {
      if (idempotent && attempt < maxAttempts) {
        await kino.sleep(450);
        continue;
      }
      return { ok: false, httpStatus: 0, status: STATUS.SITE_ERROR, code: "network_error", data: null };
    }

    const httpStatus = resp ? Number(resp.status || 0) : 0;
    const respHeaders = resp ? resp.headers : null;
    if (httpStatus === 204 || httpStatus === 205 || httpStatus === 304) {
      return { ok: true, httpStatus, status: STATUS.CONNECTED, code: null, data: null, headers: respHeaders };
    }

    let text = "";
    try {
      text = typeof resp.text === "function" ? await resp.text() : String(resp.body || "");
    } catch (_readErr) {
      text = "";
    }

    if (httpStatus >= 200 && httpStatus < 300) {
      if (options.expectJson === false) {
        return { ok: true, httpStatus, status: STATUS.CONNECTED, code: null, data: text, headers: respHeaders };
      }
      try {
        const json = text ? JSON.parse(text) : null;
        return { ok: true, httpStatus, status: STATUS.CONNECTED, code: null, data: json, headers: respHeaders };
      } catch (_parseErr) {
        // Algunos desafíos de Cloudflare devuelven HTML con 200 inesperado.
        if (isCloudflareChallenge(403, respHeaders, text)) {
          return { ok: false, httpStatus, status: STATUS.NEEDS_VERIFICATION, code: "cloudflare_challenge", data: null };
        }
        return { ok: false, httpStatus, status: STATUS.SITE_ERROR, code: "invalid_json", data: null };
      }
    }

    const classified = classifyHttpFailure(httpStatus, respHeaders, text);
    const retryable = idempotent && (httpStatus === 429 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504);
    if (retryable && attempt < maxAttempts) {
      await kino.sleep(500);
      continue;
    }

    return {
      ok: false,
      httpStatus,
      status: classified.status,
      code: classified.code,
      data: null,
      headers: respHeaders,
    };
  }

  return { ok: false, httpStatus: 0, status: STATUS.SITE_ERROR, code: "site_unavailable", data: null };
}

// ---------------------------------------------------------------------------
// Adaptador OlympusScan (extensible a futuros sitios)
// ---------------------------------------------------------------------------

function extractDisplayName(userPayload) {
  if (!userPayload || typeof userPayload !== "object") return null;
  const user = userPayload.user && typeof userPayload.user === "object"
    ? userPayload.user
    : userPayload.data && typeof userPayload.data === "object"
      ? userPayload.data
      : userPayload;
  if (user.isGuest === true || user.guest === true) return null;
  const rawName = user.username || user.name || user.displayName || user.nick || user.email;
  const id = user.id || user.user_id || user.uid;
  if (!rawName && !id) return null;
  if (rawName) return String(rawName).trim().slice(0, 64);
  return "Usuario #" + String(id).slice(0, 16);
}

function normalizeLibraryItems(payload) {
  const rawList = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.data)
      ? payload.data
      : payload && Array.isArray(payload.bookmarks)
        ? payload.bookmarks
        : [];
  const items = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    if (!row || typeof row !== "object") continue;
    const series = row.series && typeof row.series === "object" ? row.series : row;
    const id = Number(series.id || row.series_id || row.id || 0);
    if (!isFinite(id) || id <= 0) continue;
    items.push({
      id,
      slug: String(series.slug || row.slug || id),
      title: String(series.name || series.title || row.title || "Serie #" + id).slice(0, 160),
      type: String(series.type || row.type || "comic"),
      coverUrl: typeof (series.cover || row.cover) === "string" && /^https:\/\//i.test(series.cover || row.cover)
        ? String(series.cover || row.cover)
        : undefined,
      updatedAt: typeof (row.updated_at || series.updated_at) === "string"
        ? String(row.updated_at || series.updated_at)
        : undefined,
    });
  }
  return items;
}

function normalizeHistoryItems(payload, kind) {
  const rawList = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.data)
      ? payload.data
      : payload && Array.isArray(payload.chapters)
        ? payload.chapters
        : [];
  const items = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    if (!row || typeof row !== "object") continue;
    const chapterId = Number(row.chapter_id || row.id || 0);
    if (!isFinite(chapterId) || chapterId <= 0) continue;
    const series = row.series && typeof row.series === "object" ? row.series : {};
    const seriesId = Number(series.id || row.series_id || 0);
    items.push({
      chapterId,
      seriesId: isFinite(seriesId) ? seriesId : 0,
      seriesSlug: String(series.slug || row.series_slug || ""),
      seriesTitle: String(series.name || series.title || row.series_name || "Serie"),
      chapterName: String(row.name || row.chapter_name || ("Capítulo " + chapterId)),
      type: String(row.type || (kind === "novel" ? "novel" : "comic")),
      readAt: typeof (row.read_at || row.updated_at) === "string"
        ? String(row.read_at || row.updated_at)
        : undefined,
    });
  }
  return items;
}

const OLYMPUS_ADAPTER = {
  id: "olympusscan",
  name: "OlympusScan",
  baseAuthUrl: "https://" + AUTH_HOST,
  baseAppUrl: "https://" + APP_HOST,
  loginUrl: "https://" + AUTH_HOST + "/",
  verifyUrl: "https://" + APP_HOST + "/",
  cookieHosts: [AUTH_HOST, APP_HOST],
  cookieNames: ["nuxt-session", "cf_clearance"],
  authCookieName: "nuxt-session",
  cookiePaths: ["/", "/api"],

  async syncSso(session) {
    // Intercambia el código SSO de olympusxyz.com hacia zonaolympus.unlimitedcalculators.com
    // cuando la sesión solo está presente en el host de inicio de sesión.
    const codeRes = await fetchForAccount(this.baseAuthUrl + "/api/sso/code", {
      method: "POST",
      confirmWrite: true,
      session,
      origin: this.baseAuthUrl,
      referer: this.baseAuthUrl + "/",
      body: {},
    });
    if (!codeRes.ok || !codeRes.data || !codeRes.data.code) {
      return { ok: false, session };
    }
    const code = encodeURIComponent(String(codeRes.data.code));
    const consumeRes = await fetchForAccount(this.baseAppUrl + "/api/sso/consume?code=" + code + "&to=%2F", {
      method: "GET",
      expectJson: false,
      session,
      referer: this.baseAuthUrl + "/",
    });
    const setCookie = consumeRes && consumeRes.headers ? headerGet(consumeRes.headers, "set-cookie") : "";
    if (setCookie) {
      const parsed = parseCookieHeader(setCookie.split(",")[0]);
      if (!session.cookiesByHost[APP_HOST]) session.cookiesByHost[APP_HOST] = {};
      for (let i = 0; i < this.cookieNames.length; i++) {
        const name = this.cookieNames[i];
        if (parsed[name]) session.cookiesByHost[APP_HOST][name] = parsed[name];
      }
    }
    // Si el entorno no expuso Set-Cookie legible (p. ej. redirect opaco en sandbox),
    // mantenemos la cookie aislada solo en esta misma cuenta para poder validar en el host app.
    if (!session.cookiesByHost[APP_HOST] || !session.cookiesByHost[APP_HOST][this.authCookieName]) {
      const authJar = session.cookiesByHost[AUTH_HOST] || {};
      if (authJar[this.authCookieName]) {
        if (!session.cookiesByHost[APP_HOST]) session.cookiesByHost[APP_HOST] = {};
        session.cookiesByHost[APP_HOST][this.authCookieName] = authJar[this.authCookieName];
      }
    }
    session.ssoSyncedAt = safeNowIso();
    return { ok: true, session };
  },

  async validateSession(session) {
    if (!sessionHasAuthCookie(session, this)) {
      return { status: STATUS.NEEDS_LOGIN, displayName: null, code: "missing_session" };
    }
    const primary = await fetchForAccount(this.baseAppUrl + "/api/user", {
      method: "GET",
      session,
      referer: this.baseAppUrl + "/",
    });
    if (primary.ok) {
      const displayName = extractDisplayName(primary.data);
      if (!displayName) {
        return { status: STATUS.NEEDS_LOGIN, displayName: null, code: "guest_session" };
      }
      return { status: STATUS.CONNECTED, displayName, code: null };
    }

    // Si falló por Cloudflare o error de red/servidor, no pedimos repetir login.
    if (primary.status === STATUS.NEEDS_VERIFICATION || primary.status === STATUS.SITE_ERROR) {
      return { status: primary.status, displayName: null, code: primary.code };
    }

    // Si dio 401 en app host, comprobamos el host de login como respaldo.
    const fallback = await fetchForAccount(this.baseAuthUrl + "/api/user", {
      method: "GET",
      session,
      referer: this.baseAuthUrl + "/",
    });
    if (fallback.ok) {
      const displayName = extractDisplayName(fallback.data);
      if (!displayName) {
        return { status: STATUS.NEEDS_LOGIN, displayName: null, code: "guest_session" };
      }
      return { status: STATUS.CONNECTED, displayName, code: null, needsSsoSync: true };
    }
    return {
      status: fallback.status,
      displayName: null,
      code: fallback.code,
    };
  },

  async getLibrary(session, page) {
    const p = Math.max(1, Number(page) || 1);
    const res = await fetchForAccount(this.baseAppUrl + "/api/user/bookmarks?page=" + p, {
      method: "GET",
      session,
      referer: this.baseAppUrl + "/perfil",
    });
    if (!res.ok) return { ok: false, status: res.status, code: res.code, items: [] };
    return { ok: true, status: STATUS.CONNECTED, code: null, items: normalizeLibraryItems(res.data) };
  },

  async getHistory(session, kind, page) {
    const p = Math.max(1, Number(page) || 1);
    const seg = kind === "novel" ? "novel-chapters" : "comic-chapters";
    const res = await fetchForAccount(this.baseAppUrl + "/api/user/" + seg + "?page=" + p, {
      method: "GET",
      session,
      referer: this.baseAppUrl + "/perfil",
    });
    if (!res.ok) return { ok: false, status: res.status, code: res.code, items: [] };
    return { ok: true, status: STATUS.CONNECTED, code: null, items: normalizeHistoryItems(res.data, kind) };
  },

  async markChapterRead(session, chapterId, type) {
    const id = Number(chapterId);
    if (!isFinite(id) || id <= 0) {
      return { ok: false, status: STATUS.SITE_ERROR, code: "bad_input" };
    }
    const res = await fetchForAccount(this.baseAppUrl + "/api/chapters/read", {
      method: "POST",
      confirmWrite: true,
      session,
      origin: this.baseAppUrl,
      referer: this.baseAppUrl + "/",
      body: { chapter_id: id, type: type === "novel" ? "novel" : "comic" },
    });
    return { ok: res.ok, status: res.status, code: res.code };
  },

  async setBookmark(session, seriesId, active, type) {
    const id = Number(seriesId);
    if (!isFinite(id) || id <= 0) {
      return { ok: false, status: STATUS.SITE_ERROR, code: "bad_input" };
    }
    const path = active ? "/api/series/bookmark" : "/api/series/bookmark/remove";
    const res = await fetchForAccount(this.baseAppUrl + path, {
      method: "POST",
      confirmWrite: true,
      session,
      origin: this.baseAppUrl,
      referer: this.baseAppUrl + "/",
      body: { id, type: type === "novel" ? "novel" : "comic" },
    });
    return { ok: res.ok, status: res.status, code: res.code };
  },
};

const ADAPTERS = {
  olympusscan: OLYMPUS_ADAPTER,
};

function getAdapter(siteId) {
  return ADAPTERS[siteId] || null;
}

// ---------------------------------------------------------------------------
// Flujos de cuenta (conectar, verificar Cloudflare, revalidar, respaldo)
// ---------------------------------------------------------------------------

async function connectWithVisualBrowser(siteId, existingAccountId, mode, lang) {
  const adapter = getAdapter(siteId);
  if (!adapter) {
    return { ok: false, message: tr("Sitio no compatible.", "Unsupported site.", lang) };
  }
  if (!kino.visualBrowser || !kino.visualBrowser.available) {
    return {
      ok: false,
      needsFallback: true,
      message: tr(
        "La ventana web no está disponible en este aparato. Usa el respaldo manual en Opciones avanzadas.",
        "The web window is unavailable on this device. Use the manual fallback under Advanced options.",
        lang
      ),
    };
  }

  const isVerifyOnly = mode === "verify";
  const openOpts = {
    url: isVerifyOnly ? adapter.verifyUrl : adapter.loginUrl,
    title: isVerifyOnly
      ? tr("Verificar Cloudflare", "Verify Cloudflare", lang)
      : tr("Iniciar sesión · " + adapter.name, "Sign in · " + adapter.name, lang),
    userAgent: "browser",
    timeoutMs: 180000,
    doneWhen: isVerifyOnly
      ? { cookies: ["cf_clearance"] }
      : { cookies: [adapter.authCookieName] },
    collect: {
      cookies: adapter.cookieNames,
      cookiePaths: adapter.cookiePaths,
      finalUrl: true,
    },
  };

  let res;
  try {
    res = await kino.visualBrowser.open(openOpts);
  } catch (_err) {
    return {
      ok: false,
      message: tr(
        "No pudimos abrir la ventana web en este momento.",
        "We could not open the web window right now.",
        lang
      ),
    };
  }

  if (!res || res.status === "closed") {
    return { ok: false, cancelled: true, message: tr("Cancelaste la ventana.", "Window closed.", lang) };
  }
  if (res.status === "timeout") {
    return { ok: false, message: tr("Se agotó el tiempo de espera.", "The window timed out.", lang) };
  }

  const extracted = extractCookiesFromVisualResult(res, adapter);
  const existingSession = existingAccountId ? await readSession(existingAccountId) : null;
  const mergedByHost = {};

  for (let h = 0; h < adapter.cookieHosts.length; h++) {
    const host = adapter.cookieHosts[h];
    mergedByHost[host] = Object.assign(
      {},
      existingSession && existingSession.cookiesByHost ? existingSession.cookiesByHost[host] : {},
      extracted[host] || {}
    );
  }

  const session = {
    cookiesByHost: mergedByHost,
    updatedAt: safeNowIso(),
    ssoSyncedAt: existingSession ? existingSession.ssoSyncedAt : null,
  };

  if (!isVerifyOnly && !sessionHasAuthCookie(session, adapter)) {
    return {
      ok: false,
      message: tr(
        "No detectamos una sesión iniciada. Intenta entrar de nuevo.",
        "No signed-in session was detected. Please try again.",
        lang
      ),
    };
  }

  let check = await adapter.validateSession(session);
  if (check.needsSsoSync) {
    await adapter.syncSso(session);
    check = await adapter.validateSession(session);
  }

  if (check.status !== STATUS.CONNECTED) {
    if (existingAccountId) {
      await writeSession(existingAccountId, session);
      await upsertAccountMeta({
        id: existingAccountId,
        status: check.status,
        lastValidatedAt: safeNowIso(),
        lastErrorCode: check.code || null,
      });
    }
    if (check.status === STATUS.NEEDS_VERIFICATION) {
      return {
        ok: false,
        message: tr(
          "El sitio aún pide verificación de Cloudflare.",
          "The site still requests Cloudflare verification.",
          lang
        ),
      };
    }
    if (check.status === STATUS.NEEDS_LOGIN) {
      return {
        ok: false,
        message: tr(
          "La sesión detectada no corresponde a una cuenta activa.",
          "The detected session does not belong to an active account.",
          lang
        ),
      };
    }
    return {
      ok: false,
      message: tr(
        "El sitio devolvió un error temporal al validar.",
        "The site returned a temporary error during validation.",
        lang
      ),
    };
  }

  const accountId = existingAccountId || makeAccountId(adapter.id);
  await writeSession(accountId, session);
  await upsertAccountMeta({
    id: accountId,
    siteId: adapter.id,
    displayName: check.displayName,
    status: STATUS.CONNECTED,
    lastValidatedAt: safeNowIso(),
    lastErrorCode: null,
    source: "visual_browser",
  });

  return {
    ok: true,
    accountId,
    message: tr(
      "Conectada como " + check.displayName + ".",
      "Connected as " + check.displayName + ".",
      lang
    ),
  };
}

async function revalidateAccount(accountId, lang) {
  const index = await readAccountsIndex();
  const meta = index.find((a) => a.id === accountId);
  if (!meta) {
    return { ok: false, message: tr("Cuenta no encontrada.", "Account not found.", lang) };
  }
  const adapter = getAdapter(meta.siteId);
  const session = await readSession(accountId);
  if (!adapter || !session) {
    await upsertAccountMeta({
      id: accountId,
      status: STATUS.NEEDS_LOGIN,
      lastValidatedAt: safeNowIso(),
      lastErrorCode: "missing_session",
    });
    return {
      ok: false,
      message: tr("Necesita iniciar sesión de nuevo.", "Needs to sign in again.", lang),
    };
  }

  let check = await adapter.validateSession(session);
  if (check.needsSsoSync) {
    await adapter.syncSso(session);
    await writeSession(accountId, session);
    check = await adapter.validateSession(session);
  }

  await upsertAccountMeta({
    id: accountId,
    displayName: check.displayName || meta.displayName,
    status: check.status,
    lastValidatedAt: safeNowIso(),
    lastErrorCode: check.code || null,
  });

  if (check.status === STATUS.CONNECTED) {
    return {
      ok: true,
      message: tr("Sesión válida: " + (check.displayName || meta.displayName), "Valid session: " + (check.displayName || meta.displayName), lang),
    };
  }
  return { ok: false, message: statusLabel(check.status, lang) };
}

async function connectManualFallback(siteId, rawCookieHeader, lang) {
  const adapter = getAdapter(siteId);
  if (!adapter) {
    return { ok: false, message: tr("Sitio no compatible.", "Unsupported site.", lang) };
  }
  const parsed = parseCookieHeader(rawCookieHeader);
  const filtered = {};
  for (let i = 0; i < adapter.cookieNames.length; i++) {
    const name = adapter.cookieNames[i];
    if (parsed[name]) filtered[name] = parsed[name];
  }
  if (!filtered[adapter.authCookieName]) {
    return {
      ok: false,
      message: tr(
        "El texto no contiene la cookie de sesión esperada.",
        "The text does not contain the expected session cookie.",
        lang
      ),
    };
  }

  const byHost = {};
  for (let h = 0; h < adapter.cookieHosts.length; h++) {
    byHost[adapter.cookieHosts[h]] = Object.assign({}, filtered);
  }
  const session = {
    cookiesByHost: byHost,
    updatedAt: safeNowIso(),
    ssoSyncedAt: null,
  };

  let check = await adapter.validateSession(session);
  if (check.needsSsoSync) {
    await adapter.syncSso(session);
    check = await adapter.validateSession(session);
  }

  if (check.status !== STATUS.CONNECTED) {
    return {
      ok: false,
      message: statusLabel(check.status, lang),
    };
  }

  const accountId = makeAccountId(adapter.id);
  await writeSession(accountId, session);
  await upsertAccountMeta({
    id: accountId,
    siteId: adapter.id,
    displayName: check.displayName,
    status: STATUS.CONNECTED,
    lastValidatedAt: safeNowIso(),
    lastErrorCode: null,
    source: "manual_fallback",
  });

  return {
    ok: true,
    accountId,
    message: tr("Cuenta guardada de forma segura.", "Account saved safely.", lang),
  };
}

// ---------------------------------------------------------------------------
// Puerta de protocolo (provides: mangaAccounts) — nunca expone cookies/tokens
// ---------------------------------------------------------------------------

function sanitizeAccountForProtocol(acc) {
  const out = {
    id: String(acc.id),
    siteId: String(acc.siteId),
    displayName: String(acc.displayName),
    status: String(acc.status),
  };
  if (acc.lastValidatedAt) out.lastValidatedAt = String(acc.lastValidatedAt);
  if (acc.lastErrorCode) out.lastErrorCode = String(acc.lastErrorCode);
  return out;
}

async function resolveAccountAndSession(accountId) {
  if (typeof accountId !== "string" || !accountId.trim()) {
    throw new Error("invalid_account");
  }
  const index = await readAccountsIndex();
  const meta = index.find((a) => a.id === accountId);
  if (!meta) throw new Error("account_not_found");
  const adapter = getAdapter(meta.siteId);
  if (!adapter) throw new Error("unsupported_site");
  const session = await readSession(meta.id);
  if (!session) throw new Error("missing_session");
  return { meta, adapter, session };
}

export async function proto_mangaAccounts_listAccounts(arg) {
  const filterSite = arg && typeof arg.siteId === "string" ? arg.siteId.trim() : null;
  const index = await readAccountsIndex();
  const rows = filterSite ? index.filter((a) => a.siteId === filterSite) : index;
  return rows.map(sanitizeAccountForProtocol);
}

export async function proto_mangaAccounts_getLibrary(arg) {
  const { meta, adapter, session } = await resolveAccountAndSession(arg && arg.accountId);
  const res = await adapter.getLibrary(session, arg && arg.page);
  if (!res.ok) {
    await upsertAccountMeta({
      id: meta.id,
      status: res.status,
      lastValidatedAt: safeNowIso(),
      lastErrorCode: res.code,
    });
    throw new Error("upstream_error");
  }
  return res.items;
}

export async function proto_mangaAccounts_getHistory(arg) {
  const { meta, adapter, session } = await resolveAccountAndSession(arg && arg.accountId);
  const kind = arg && arg.kind === "novel" ? "novel" : "comic";
  const res = await adapter.getHistory(session, kind, arg && arg.page);
  if (!res.ok) {
    await upsertAccountMeta({
      id: meta.id,
      status: res.status,
      lastValidatedAt: safeNowIso(),
      lastErrorCode: res.code,
    });
    throw new Error("upstream_error");
  }
  return res.items;
}

export async function proto_mangaAccounts_markChapterRead(arg) {
  const { meta, adapter, session } = await resolveAccountAndSession(arg && arg.accountId);
  const res = await adapter.markChapterRead(session, arg && arg.chapterId, arg && arg.type);
  if (!res.ok) {
    await upsertAccountMeta({
      id: meta.id,
      status: res.status,
      lastValidatedAt: safeNowIso(),
      lastErrorCode: res.code,
    });
    return { ok: false, message: statusLabel(res.status, "es") };
  }
  return { ok: true, message: "Capítulo marcado como leído." };
}

export async function proto_mangaAccounts_setBookmark(arg) {
  const { meta, adapter, session } = await resolveAccountAndSession(arg && arg.accountId);
  const active = Boolean(arg && arg.active);
  const res = await adapter.setBookmark(session, arg && arg.seriesId, active, arg && arg.type);
  if (!res.ok) {
    await upsertAccountMeta({
      id: meta.id,
      status: res.status,
      lastValidatedAt: safeNowIso(),
      lastErrorCode: res.code,
    });
    return { ok: false, message: statusLabel(res.status, "es") };
  }
  return { ok: true, message: active ? "Guardado en favoritos." : "Quitado de favoritos." };
}

// ---------------------------------------------------------------------------
// Construcción de pantallas de Kino (una sola AppBar compacta, <= 600 nodos)
// ---------------------------------------------------------------------------

function buildAccountCard(acc, lang) {
  const isConnected = acc.status === STATUS.CONNECTED;
  let primaryLabel = tr("Abrir", "Open", lang);
  let primaryEvent = "open_detail";

  if (acc.status === STATUS.NEEDS_VERIFICATION) {
    primaryLabel = tr("Verificar Cloudflare", "Verify Cloudflare", lang);
    primaryEvent = "verify_account";
  } else if (acc.status === STATUS.NEEDS_LOGIN) {
    primaryLabel = tr("Reconectar", "Reconnect", lang);
    primaryEvent = "reconnect_account";
  } else if (acc.status === STATUS.SITE_ERROR) {
    primaryLabel = tr("Reintentar", "Retry", lang);
    primaryEvent = "revalidate_account";
  }

  return {
    type: "card",
    canRequestFocus: true,
    children: [
      {
        type: "listTile",
        leading: { type: "icon", name: statusIcon(acc.status), color: statusColor(acc.status) },
        title: isConnected
          ? tr("Conectada como " + acc.displayName, "Connected as " + acc.displayName, lang)
          : acc.displayName || "OlympusScan",
        subtitle:
          statusLabel(acc.status, lang) +
          " · " +
          formatShortDate(acc.lastValidatedAt, lang),
      },
      {
        type: "row",
        gap: 8,
        children: [
          {
            type: "button",
            label: primaryLabel,
            variant: "primary",
            onTap: primaryEvent,
            arg: String(acc.id),
          },
          {
            type: "button",
            label: tr("Validar", "Check", lang),
            variant: "secondary",
            onTap: "revalidate_account",
            arg: String(acc.id),
          },
          {
            type: "button",
            label: tr("Borrar", "Delete", lang),
            variant: "text",
            onTap: "confirm_delete",
            arg: String(acc.id),
          },
        ],
      },
    ],
  };
}

function buildMainBody(state, ctx) {
  const lang = ctx.lang || "es";
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];
  const children = [];
  const visualAvailable = Boolean(kino.visualBrowser && kino.visualBrowser.available);

  if (state.notice) {
    children.push({
      type: "banner",
      text: redactText(state.notice),
      role: state.noticeTone || "info",
    });
  }

  if (ctx.device === "desktop" || !visualAvailable) {
    children.push({
      type: "banner",
      text: tr(
        "En este aparato la ventana web no está disponible. Puedes conectar desde tu celular o usar Opciones avanzadas.",
        "The web window is unavailable on this device. Connect from your phone or use Advanced options.",
        lang
      ),
      role: "warning",
    });
  } else if (ctx.device === "tv") {
    children.push({
      type: "banner",
      text: tr(
        "En TV el inicio de sesión web es experimental. Si se complica con el control, puedes usar Opciones avanzadas.",
        "Web sign-in on TV is experimental. If remote navigation is tricky, use Advanced options.",
        lang
      ),
      role: "info",
    });
  }

  children.push({
    type: "card",
    canRequestFocus: true,
    children: [
      {
        type: "listTile",
        leading: { type: "icon", name: "bookmark", color: "primary" },
        title: "OlympusScan",
        subtitle: tr(
          "olympusxyz.com · Sesión aislada en este aparato",
          "olympusxyz.com · Isolated device-only session",
          lang
        ),
      },
      {
        type: "row",
        gap: 8,
        children: [
          {
            type: "button",
            label: accounts.length > 0
              ? tr("Agregar otra cuenta", "Add another account", lang)
              : tr("Conectar cuenta", "Connect account", lang),
            variant: "primary",
            autofocus: true,
            onTap: "connect_account",
            arg: "olympusscan",
          },
          {
            type: "button",
            label: tr("Actualizar", "Refresh", lang),
            variant: "secondary",
            onTap: "refresh_all",
          },
        ],
      },
    ],
  });

  if (accounts.length === 0) {
    children.push({
      type: "emptyState",
      icon: "person",
      title: tr("Sin cuentas conectadas", "No connected accounts", lang),
      text: tr(
        "Toca Conectar cuenta para iniciar sesión en la ventana real del sitio sin copiar cookies.",
        "Tap Connect account to sign in inside the site's real window without copying cookies.",
        lang
      ),
    });
  } else {
    children.push({
      type: "text",
      text: tr("Cuentas guardadas", "Saved accounts", lang),
      style: "title",
    });
    for (let i = 0; i < accounts.length; i++) {
      children.push(buildAccountCard(accounts[i], lang));
    }
  }

  children.push({
    type: "button",
    label: state.showAdvanced
      ? tr("Ocultar opciones avanzadas", "Hide advanced options", lang)
      : tr("Opciones avanzadas (respaldo manual)", "Advanced options (manual fallback)", lang),
    variant: "text",
    onTap: "toggle_advanced",
  });

  if (state.showAdvanced) {
    children.push({
      type: "card",
      children: [
        {
          type: "text",
          text: tr(
            "Respaldo manual para cuando la ventana web no esté disponible. Nunca mostramos ni guardamos este texto en logs.",
            "Manual fallback when the web window is unavailable. We never display or log this text.",
            lang
          ),
          style: "caption",
        },
        {
          type: "textInput",
          key: "manualCookie",
          label: tr("Encabezado de sesión", "Session header", lang),
          placeholder: tr("Encabezado Cookie del sitio", "Site Cookie header", lang),
          secret: true,
        },
        {
          type: "button",
          label: tr("Guardar y validar respaldo", "Save and check fallback", lang),
          variant: "secondary",
          onTap: "save_manual_fallback",
          arg: "olympusscan",
        },
      ],
    });
  }

  if (state.pendingDelete && state.pendingDelete.accountId) {
    children.push({
      type: "card",
      children: [
        {
          type: "text",
          text: tr(
            "¿Borrar la cuenta " + (state.pendingDelete.displayName || "") + "?",
            "Delete account " + (state.pendingDelete.displayName || "") + "?",
            lang
          ),
          style: "title",
        },
        {
          type: "text",
          text: tr(
            "Se eliminarán tanto los datos visibles como la sesión guardada en este aparato.",
            "Both visible info and the saved session on this device will be removed.",
            lang
          ),
          style: "caption",
        },
        {
          type: "row",
          gap: 8,
          children: [
            {
              type: "button",
              label: tr("Sí, borrar", "Yes, delete", lang),
              variant: "primary",
              onTap: "do_delete",
              arg: String(state.pendingDelete.accountId),
            },
            {
              type: "button",
              label: tr("Cancelar", "Cancel", lang),
              variant: "secondary",
              onTap: "cancel_delete",
            },
          ],
        },
      ],
    });
  }

  return {
    type: "scroll",
    children: [
      {
        type: "col",
        gap: 12,
        children,
      },
    ],
  };
}

function buildDetailBody(state, ctx) {
  const lang = ctx.lang || "es";
  const detail = state.detail || {};
  const acc = detail.account;
  if (!acc) {
    return {
      type: "emptyState",
      icon: "person",
      title: tr("Cuenta no encontrada", "Account not found", lang),
      text: tr("Vuelve a la lista principal.", "Return to the main list.", lang),
    };
  }

  const tab = detail.tab || "library";
  const items = tab === "library" ? (detail.library || []) : (detail.history || []);
  const children = [];

  if (state.notice) {
    children.push({
      type: "banner",
      text: redactText(state.notice),
      role: state.noticeTone || "info",
    });
  }

  children.push({
    type: "card",
    canRequestFocus: true,
    children: [
      {
        type: "listTile",
        leading: { type: "icon", name: statusIcon(acc.status), color: statusColor(acc.status) },
        title: acc.displayName,
        subtitle: statusLabel(acc.status, lang) + " · " + formatShortDate(acc.lastValidatedAt, lang),
      },
      {
        type: "row",
        gap: 8,
        children: [
          {
            type: "button",
            label: tr("Validar", "Check", lang),
            variant: "secondary",
            onTap: "revalidate_account",
            arg: String(acc.id),
          },
          {
            type: "button",
            label: tr("Verificar Cloudflare", "Verify Cloudflare", lang),
            variant: "secondary",
            onTap: "verify_account",
            arg: String(acc.id),
          },
        ],
      },
    ],
  });

  children.push({
    type: "tabs",
    key: "detail_tabs",
    value: tab,
    tabs: [
      { value: "library", label: tr("Favoritos", "Bookmarks", lang) },
      { value: "history", label: tr("Historial", "History", lang) },
    ],
    onChange: "detail_tab",
  });

  if (items.length === 0) {
    children.push({
      type: "emptyState",
      icon: "bookmark",
      title: tab === "library"
        ? tr("Sin favoritos cargados", "No bookmarks loaded", lang)
        : tr("Sin historial cargado", "No history loaded", lang),
      text: tr(
        "Si la sesión está activa, toca Actualizar para consultar el sitio.",
        "If the session is active, tap Refresh to query the site.",
        lang
      ),
    });
  } else {
    const visible = items.slice(0, 20);
    for (let i = 0; i < visible.length; i++) {
      const it = visible[i];
      if (tab === "library") {
        children.push({
          type: "listTile",
          canRequestFocus: true,
          leading: { type: "icon", name: "bookmark", color: "primary" },
          title: it.title,
          subtitle: it.type,
        });
      } else {
        children.push({
          type: "listTile",
          canRequestFocus: true,
          leading: { type: "icon", name: "check", color: "muted" },
          title: it.seriesTitle,
          subtitle: it.chapterName,
        });
      }
    }
  }

  return {
    type: "scroll",
    children: [
      {
        type: "col",
        gap: 12,
        children,
      },
    ],
  };
}

export async function screen(ctx) {
  const safeCtx = ctx || {};
  const lang = safeCtx.lang || "es";
  const route = safeCtx.route || { name: "main", params: {} };
  const state = safeCtx.state || {};
  const isDetail = route.name === "detail";

  return {
    type: "scaffold",
    appBar: {
      type: "appBar",
      mergeWithKinoBar: true,
      dense: true,
      title: isDetail
        ? tr("Detalle de cuenta", "Account detail", lang)
        : tr("Cuentas de Manga", "Manga Accounts", lang),
      leading: {
        type: "button",
        variant: "icon",
        icon: isDetail ? "arrow_back" : "close",
        label: isDetail ? tr("Volver", "Back", lang) : tr("Cerrar", "Close", lang),
        onTap: isDetail ? { go: { back: true } } : { go: { close: true } },
      },
    },
    body: isDetail ? buildDetailBody(state, safeCtx) : buildMainBody(state, safeCtx),
  };
}

export async function screenEvent(ev, ctx) {
  const event = ev || {};
  const safeCtx = ctx || {};
  const lang = safeCtx.lang || "es";
  const name = String(event.name || "");
  const rawArg = event.arg !== undefined ? event.arg : event.args;
  const args = rawArg && typeof rawArg === "object" ? rawArg : {};
  const strArg = typeof rawArg === "string" ? rawArg : "";
  const accountIdArg = args.accountId || strArg || null;
  const siteIdArg = args.siteId || (ADAPTERS[strArg] ? strArg : "olympusscan");

  if (name === "open") {
    const accounts = await readAccountsIndex();
    return { state: { accounts, notice: null, noticeTone: "info", pendingDelete: null } };
  }

  if (name === "toggle_advanced") {
    const current = Boolean(safeCtx.state && safeCtx.state.showAdvanced);
    return { state: { showAdvanced: !current } };
  }

  if (name === "refresh_all") {
    const accounts = await readAccountsIndex();
    return {
      state: {
        accounts,
        notice: tr("Lista actualizada.", "List refreshed.", lang),
        noticeTone: "info",
      },
    };
  }

  if (name === "connect_account" || name === "reconnect_account") {
    const result = await connectWithVisualBrowser(
      siteIdArg,
      name === "reconnect_account" ? accountIdArg : (args.accountId || null),
      "login",
      lang
    );
    const accounts = await readAccountsIndex();
    return {
      state: {
        accounts,
        showAdvanced: Boolean(result.needsFallback),
        notice: result.message,
        noticeTone: result.ok ? "success" : "warning",
      },
    };
  }

  if (name === "verify_account") {
    const result = await connectWithVisualBrowser(
      siteIdArg,
      accountIdArg,
      "verify",
      lang
    );
    const accounts = await readAccountsIndex();
    const updatedAcc = accountIdArg ? accounts.find((a) => a.id === accountIdArg) : null;
    const prevDetail = safeCtx.state && safeCtx.state.detail;
    return {
      state: {
        accounts,
        detail: prevDetail && updatedAcc ? Object.assign({}, prevDetail, { account: updatedAcc }) : prevDetail,
        notice: result.message,
        noticeTone: result.ok ? "success" : "warning",
      },
    };
  }

  if (name === "revalidate_account") {
    const result = await revalidateAccount(accountIdArg, lang);
    const accounts = await readAccountsIndex();
    const updatedAcc = accountIdArg ? accounts.find((a) => a.id === accountIdArg) : null;
    const prevDetail = safeCtx.state && safeCtx.state.detail;
    return {
      state: {
        accounts,
        detail: prevDetail && updatedAcc ? Object.assign({}, prevDetail, { account: updatedAcc }) : prevDetail,
        notice: result.message,
        noticeTone: result.ok ? "success" : "warning",
      },
    };
  }

  if (name === "save_manual_fallback") {
    const inputs = (safeCtx.state && safeCtx.state.inputs) || {};
    const rawCookie = String(event.value || inputs.manualCookie || "").trim();
    const result = await connectManualFallback(siteIdArg, rawCookie, lang);
    const accounts = await readAccountsIndex();
    return {
      state: {
        accounts,
        inputs: { manualCookie: "" },
        notice: result.message,
        noticeTone: result.ok ? "success" : "warning",
      },
    };
  }

  if (name === "confirm_delete") {
    const accounts = await readAccountsIndex();
    const target = accounts.find((a) => a.id === accountIdArg);
    return {
      state: {
        pendingDelete: {
          accountId: String(accountIdArg || ""),
          displayName: String((target && target.displayName) || args.displayName || ""),
        },
      },
    };
  }

  if (name === "cancel_delete") {
    return { state: { pendingDelete: null } };
  }

  if (name === "do_delete") {
    const accounts = await deleteAccountRecords(String(accountIdArg || ""));
    return {
      state: {
        accounts,
        pendingDelete: null,
        notice: tr("Cuenta y sesión eliminadas.", "Account and session deleted.", lang),
        noticeTone: "info",
      },
    };
  }

  if (name === "open_detail") {
    const accounts = await readAccountsIndex();
    const acc = accounts.find((a) => a.id === accountIdArg);
    if (!acc) return { state: { notice: tr("Cuenta no encontrada.", "Account not found.", lang) } };
    const adapter = getAdapter(acc.siteId);
    const session = await readSession(acc.id);
    let library = [];
    let history = [];
    if (adapter && session && acc.status === STATUS.CONNECTED) {
      const libRes = await adapter.getLibrary(session, 1);
      if (libRes.ok) library = libRes.items;
      const histRes = await adapter.getHistory(session, "comic", 1);
      if (histRes.ok) history = histRes.items;
    }
    return {
      route: { push: "detail", params: { accountId: acc.id } },
      state: {
        detail: { account: acc, tab: "library", library, history },
        notice: null,
      },
    };
  }

  if (name === "detail_tab") {
    const prevDetail = (safeCtx.state && safeCtx.state.detail) || {};
    const nextTab = event.value === "history" ? "history" : "library";
    return {
      state: {
        detail: Object.assign({}, prevDetail, { tab: nextTab }),
      },
    };
  }

  return {};
}
