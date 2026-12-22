// Cuentas de Manga — Plugin de Kino v0.3.3 (QuickJS ES Module)
// Sin globals de Node ni navegador: usa únicamente kino.fetch, kino.sleep,
// kino.storage, kino.cookies, kino.visualBrowser, kino.lang y kino.error.

const STORAGE_INDEX_KEY = "accounts_index_v1";
const STORAGE_SESSION_PREFIX = "session_v1:";
const STORAGE_LIKES_PREFIX = "likes_v1:";
const STORAGE_PREFS_KEY = "prefs_v1";
const STORAGE_DIAG_KEY = "diag_v1";
const RATE_LIMIT_MS = 40;
const MAX_GET_RETRIES = 1;
const DEFAULT_SITE_ID = "olympusscan";
const OLYMPUS_COOKIE_NAMES = ["nuxt-session", "cf_clearance", "__cf_bm"];
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";

// Registro único de sitios: olympusxyz.com (login/perfil) y
// zonaolympus.unlimitedcalculators.com (catálogo/API) pertenecen al MISMO sitio.
const SITES = {
  olympusscan: {
    id: "olympusscan",
    name: "OlympusScan",
    shortName: "Olympus",
    authHost: "olympusxyz.com",
    appHost: "zonaolympus.unlimitedcalculators.com",
    loginUrl: "https://olympusxyz.com/",
    subtitleEs: "olympusxyz.com · zonaolympus (mismo sitio y cuenta)",
    subtitleEn: "olympusxyz.com · zonaolympus (same site and account)",
  },
};

const SITE_ORDER = ["olympusscan"];

// Caché volátil en memoria por sitio activo.
// Al cambiar de sitio con switch_site se borra POR COMPLETO, sin tocar cookies.
let runtime = createEmptyRuntime(DEFAULT_SITE_ID);
let lastRequestAt = 0;

function createEmptyRuntime(siteId) {
  return {
    siteId: SITES[siteId] ? siteId : DEFAULT_SITE_ID,
    homeLoaded: false,
    homePage: 1,
    homeHasMore: true,
    newChapters: [],
    catalogLoaded: false,
    catalogKey: "",
    catalogItems: [],
    catalogPage: 1,
    catalogLastPage: 1,
    catalogHasMore: true,
    genresLoaded: false,
    genres: [],
    seriesListLoaded: false,
    seriesList: [],
    bookmarksLoaded: false,
    bookmarksAccountId: null,
    bookmarksPage: 1,
    bookmarksHasMore: true,
    bookmarks: [],
    likesLoaded: false,
    likesAccountId: null,
    likesPage: 1,
    likesHasMore: false,
    likes: [],
    historyLoaded: false,
    historyAccountId: null,
    historyPage: 1,
    historyHasMore: true,
    history: [],
    seriesDetailKey: "",
    seriesDetailCacheKey: "",
    seriesDetail: null,
    chapters: [],
    chaptersPage: 1,
    chaptersLastPage: 1,
    chaptersTotal: 0,
    chaptersHasMore: false,
    seriesStatus: { bookmarked: false, liked: false },
    chapterPagesKey: "",
    chapterPages: [],
    chapterPagesNotice: null,
    itemIndex: Object.create(null),
  };
}

function clearSiteRuntimeCache(nextSiteId) {
  runtime = createEmptyRuntime(nextSiteId);
}

// ---------------------------------------------------------------------------
// Localización (es Bogotá con tuteo / en-US)
// ---------------------------------------------------------------------------
function resolveLang(ctx) {
  const raw = (ctx && ctx.lang) || (typeof kino !== "undefined" && kino.lang) || "es";
  return String(raw).toLowerCase().startsWith("en") ? "en-US" : "es";
}

function isTvDevice(ctx) {
  const raw = (ctx && ctx.device) || (typeof kino !== "undefined" && kino.device) || "phone";
  return String(raw).toLowerCase() === "tv";
}

function tr(lang, es, en) {
  return lang === "en-US" ? en : es;
}

function statusLabel(status, lang) {
  switch (status) {
    case "connected":
      return tr(lang, "Conectada", "Connected");
    case "needs_verification":
      return tr(lang, "Necesita verificación", "Needs verification");
    case "needs_login":
      return tr(lang, "Necesita iniciar sesión", "Sign in required");
    case "site_error":
      return tr(lang, "Error del sitio", "Site error");
    default:
      return tr(lang, "Sin conectar", "Not connected");
  }
}

// ---------------------------------------------------------------------------
// Utilidades puras y saneamiento
// ---------------------------------------------------------------------------
function safeId(prefix) {
  const rand = Math.floor(Math.random() * 0xffffff).toString(16);
  return prefix + "_" + Date.now().toString(36) + "_" + rand;
}

function redactText(text) {
  if (!text) return "";
  return String(text)
    .replace(/(nuxt-session|cf_clearance|__cf_bm|session|token|password|cookie)\s*[:=]\s*[^\s;,"']+/gi, "$1=[redacted]")
    .slice(0, 240);
}

function makeKinoError(code, userMessage) {
  if (typeof kino !== "undefined" && typeof kino.error === "function") {
    return kino.error(code, userMessage);
  }
  const err = new Error(userMessage || code);
  err.code = code;
  err.userMessage = userMessage || code;
  return err;
}

function normalizeSiteId(raw) {
  if (raw === "zonaolympus") return DEFAULT_SITE_ID;
  return SITES[raw] ? raw : DEFAULT_SITE_ID;
}

function parseArg(rawArg, rawArgs) {
  if (rawArgs && typeof rawArgs === "object") return rawArgs;
  if (typeof rawArg !== "string" || !rawArg) return {};
  if (rawArg.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawArg);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return { value: rawArg };
    }
  }
  return { value: rawArg };
}

function normalizeCoverUrl(raw, appHost) {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("//")) return "https:" + trimmed;
  if (trimmed.startsWith("/")) return "https://" + appHost + trimmed;
  return "";
}

function normalizeType(t) {
  return String(t || "").toLowerCase() === "novel" ? "novel" : "comic";
}

function cleanSlug(slug) {
  return String(slug || "").trim().replace(/^\/+/, "").replace(/^(comic|novel)-/i, "");
}

function seriesPathSlug(type, slug) {
  return normalizeType(type) + "-" + cleanSlug(slug);
}

function shortDate(iso) {
  if (!iso || typeof iso !== "string") return "";
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function cleanText(raw, maxLen) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen || 280);
}

function dedupeByKey(existing, incoming, keyFn) {
  const seen = Object.create(null);
  const out = [];
  for (let i = 0; i < existing.length; i++) {
    const k = keyFn(existing[i]);
    if (!seen[k]) {
      seen[k] = true;
      out.push(existing[i]);
    }
  }
  for (let i = 0; i < incoming.length; i++) {
    const k = keyFn(incoming[i]);
    if (!seen[k]) {
      seen[k] = true;
      out.push(incoming[i]);
    }
  }
  return out;
}

function indexItem(item) {
  if (!item || !item.slug) return "";
  const key = normalizeType(item.type) + ":" + String(item.id || cleanSlug(item.slug)).slice(0, 48);
  runtime.itemIndex[key] = {
    id: Number(item.id) || 0,
    slug: cleanSlug(item.slug),
    title: String(item.title || item.name || item.slug).slice(0, 120),
    type: normalizeType(item.type),
    coverUrl: item.coverUrl || "",
    statusName: item.statusName || "",
    chapterCount: Number(item.chapterCount) || 0,
    latestChapter: item.latestChapter || "",
  };
  return key;
}

function resolveIndexedItem(key) {
  if (!key) return null;
  if (runtime.itemIndex[key]) return runtime.itemIndex[key];
  const all = [].concat(runtime.catalogItems, runtime.newChapters, runtime.bookmarks, runtime.likes, runtime.history);
  for (let i = 0; i < all.length; i++) {
    const it = all[i];
    if (!it) continue;
    const candidate = normalizeType(it.type) + ":" + String(it.id || cleanSlug(it.slug)).slice(0, 48);
    if (candidate === key || cleanSlug(it.slug) === key) return it;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Almacenamiento separado (metadatos visibles vs sesiones privadas)
// ---------------------------------------------------------------------------
async function readJsonStorage(key, fallback) {
  try {
    const raw = await kino.storage.get(key);
    if (!raw) return fallback;
    if (typeof raw === "string") return JSON.parse(raw);
    return raw;
  } catch {
    return fallback;
  }
}

async function writeJsonStorage(key, value) {
  await kino.storage.set(key, JSON.stringify(value));
}

async function getAccountsIndex() {
  const list = await readJsonStorage(STORAGE_INDEX_KEY, []);
  if (!Array.isArray(list)) return [];
  // Migración transparente: cualquier cuenta guardada bajo el antiguo "zonaolympus"
  // se unifica bajo "olympusscan" porque es el mismo sitio.
  let changed = false;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].siteId === "zonaolympus") {
      list[i].siteId = DEFAULT_SITE_ID;
      changed = true;
    }
  }
  if (changed) await writeJsonStorage(STORAGE_INDEX_KEY, list);
  return list;
}

async function saveAccountsIndex(list) {
  await writeJsonStorage(STORAGE_INDEX_KEY, Array.isArray(list) ? list : []);
}

async function getPrefs() {
  const prefs = await readJsonStorage(STORAGE_PREFS_KEY, {});
  const activeSiteId = normalizeSiteId(prefs && prefs.activeSiteId);
  const rawMap = prefs && prefs.activeAccountBySite && typeof prefs.activeAccountBySite === "object"
    ? prefs.activeAccountBySite
    : {};
  const activeAccountBySite = {};
  if (rawMap.olympusscan) activeAccountBySite.olympusscan = rawMap.olympusscan;
  else if (rawMap.zonaolympus) activeAccountBySite.olympusscan = rawMap.zonaolympus;
  return { activeSiteId, activeAccountBySite };
}

async function savePrefs(prefs) {
  await writeJsonStorage(STORAGE_PREFS_KEY, prefs);
}

async function getAccountSession(accountId) {
  if (!accountId) return null;
  const sess = await readJsonStorage(STORAGE_SESSION_PREFIX + accountId, null);
  if (!sess || typeof sess !== "object") return null;
  if (!sess.cookiesByHost || typeof sess.cookiesByHost !== "object") {
    sess.cookiesByHost = {};
  }
  return sess;
}

async function saveAccountSession(accountId, session) {
  if (!accountId) return;
  await writeJsonStorage(STORAGE_SESSION_PREFIX + accountId, session);
}

async function removeAccountSession(accountId) {
  if (!accountId) return;
  try {
    await kino.storage.remove(STORAGE_SESSION_PREFIX + accountId);
  } catch {
    // Si no existía, ignorar.
  }
}

function likesStorageKey(siteId, accountId) {
  return STORAGE_LIKES_PREFIX + normalizeSiteId(siteId) + ":" + String(accountId || "");
}

async function getStoredLikes(siteId, accountId) {
  if (!accountId) return [];
  const list = await readJsonStorage(likesStorageKey(siteId, accountId), []);
  return Array.isArray(list) ? list : [];
}

async function saveStoredLikes(siteId, accountId, list) {
  if (!accountId) return;
  await writeJsonStorage(likesStorageKey(siteId, accountId), Array.isArray(list) ? list.slice(0, 200) : []);
}

async function removeStoredLikes(siteId, accountId) {
  if (!accountId) return;
  try {
    await kino.storage.remove(likesStorageKey(siteId, accountId));
  } catch {
    // Si no existía, ignorar.
  }
}

async function upsertStoredLike(siteId, accountId, series, active) {
  if (!accountId || !series || !series.slug) return [];
  const slug = cleanSlug(series.slug);
  const type = normalizeType(series.type);
  const current = await getStoredLikes(siteId, accountId);
  const filtered = current.filter(
    (it) => !(cleanSlug(it && it.slug) === slug && normalizeType(it && it.type) === type)
  );
  if (active) {
    filtered.unshift({
      id: Number(series.id) || 0,
      slug,
      title: String(series.title || series.name || slug).slice(0, 120),
      type,
      coverUrl: series.coverUrl || "",
      statusName: series.statusName || "",
      chapterCount: Number(series.chapterCount) || 0,
      latestChapter: series.latestChapter || "",
      likedAt: new Date().toISOString(),
    });
  }
  await saveStoredLikes(siteId, accountId, filtered);
  return filtered;
}

async function getDiag() {
  return readJsonStorage(STORAGE_DIAG_KEY, null);
}

async function saveDiag(diag) {
  if (!diag || typeof diag !== "object") return;
  // Solo datos no secretos: estados, nombres de cookie y host. Nunca valores.
  const safe = {
    at: String(diag.at || new Date().toISOString()),
    windowStatus: String(diag.windowStatus || "—").slice(0, 40),
    cookieNames: Array.isArray(diag.cookieNames)
      ? diag.cookieNames.map((n) => String(n).slice(0, 64)).slice(0, 12)
      : [],
    finalHost: String(diag.finalHost || "—").slice(0, 80),
    authStatus: String(diag.authStatus || "—").slice(0, 60),
    appStatus: String(diag.appStatus || "—").slice(0, 60),
    sso: String(diag.sso || "—").slice(0, 40),
    note: redactText(String(diag.note || "")).slice(0, 160),
  };
  await writeJsonStorage(STORAGE_DIAG_KEY, safe);
}

function getActiveAccount(accounts, prefs, siteId) {
  const norm = normalizeSiteId(siteId);
  const siteAccounts = accounts.filter((a) => normalizeSiteId(a.siteId) === norm);
  if (siteAccounts.length === 0) return null;
  const chosenId = prefs && prefs.activeAccountBySite && prefs.activeAccountBySite[norm];
  if (chosenId) {
    const found = siteAccounts.find((a) => a.id === chosenId);
    if (found) return found;
  }
  const connected = siteAccounts.find((a) => a.status === "connected");
  return connected || siteAccounts[0];
}

// ---------------------------------------------------------------------------
// Cookies aisladas por cuenta y host
// ---------------------------------------------------------------------------
function hostOfUrl(url) {
  const m = String(url || "").match(/^https?:\/\/([^/:?#]+)/i);
  return m ? m[1].toLowerCase() : "";
}

function parseSetCookieHeader(rawHeader) {
  if (!rawHeader) return [];
  const entries = Array.isArray(rawHeader) ? rawHeader : String(rawHeader).split(/,(?=\s*[^;=,\s]+=[^;]+)/);
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    const firstPart = String(entries[i]).split(";")[0].trim();
    const eq = firstPart.indexOf("=");
    if (eq <= 0) continue;
    const name = firstPart.slice(0, eq).trim();
    const value = firstPart.slice(eq + 1).trim();
    if (name && value) out.push({ name, value });
  }
  return out;
}

function parseCookieHeaderString(raw) {
  const out = [];
  const parts = String(raw || "").split(";");
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i].trim();
    const eq = seg.indexOf("=");
    if (eq <= 0) continue;
    const name = seg.slice(0, eq).trim();
    const value = seg.slice(eq + 1).trim();
    if (name && value) out.push({ name, value });
  }
  return out;
}

function applyCookiesToJar(jar, host, cookies) {
  if (!jar || !host || !Array.isArray(cookies)) return;
  const h = host.toLowerCase();
  if (!jar[h]) jar[h] = {};
  for (let i = 0; i < cookies.length; i++) {
    const c = cookies[i];
    if (!c || !c.name) continue;
    jar[h][c.name] = String(c.value || "");
  }
}

function applyCollectedCookies(jar, site, rawCookies) {
  if (!rawCookies) return;
  // Kino real devuelve un objeto plano { "nuxt-session": "...", "cf_clearance": "..." }.
  if (!Array.isArray(rawCookies) && typeof rawCookies === "object") {
    const pairs = Object.keys(rawCookies)
      .filter((k) => rawCookies[k] !== undefined && rawCookies[k] !== null && rawCookies[k] !== "")
      .map((k) => ({ name: k, value: String(rawCookies[k]) }));
    if (pairs.length > 0) {
      applyCookiesToJar(jar, site.authHost, pairs);
      applyCookiesToJar(jar, site.appHost, pairs);
    }
    return;
  }
  if (Array.isArray(rawCookies)) {
    for (let i = 0; i < rawCookies.length; i++) {
      const c = rawCookies[i];
      if (!c || !c.name) continue;
      const domain = String(c.domain || site.authHost).toLowerCase();
      applyCookiesToJar(jar, domain, [{ name: c.name, value: c.value }]);
    }
  }
}

function buildCookieHeader(jar, host) {
  if (!jar || !host) return "";
  const h = host.toLowerCase();
  const merged = {};
  const keys = Object.keys(jar);
  for (let i = 0; i < keys.length; i++) {
    const d = keys[i];
    const normalized = d.startsWith(".") ? d.slice(1) : d;
    if (h === normalized || h.endsWith("." + normalized)) {
      const bucket = jar[d];
      if (bucket && typeof bucket === "object") {
        const names = Object.keys(bucket);
        for (let j = 0; j < names.length; j++) {
          merged[names[j]] = bucket[names[j]];
        }
      }
    }
  }
  return Object.keys(merged)
    .filter((k) => merged[k] !== "")
    .map((k) => k + "=" + merged[k])
    .join("; ");
}

function readHeader(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  if (typeof headers.get === "function") {
    return headers.get(name) || headers.get(lower) || "";
  }
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) return headers[keys[i]];
  }
  return "";
}

// ---------------------------------------------------------------------------
// Cliente HTTP rápido con reintento único solo en GET transitorio
// ---------------------------------------------------------------------------
async function waitRateLimit() {
  const now = Date.now();
  const diff = now - lastRequestAt;
  if (diff < RATE_LIMIT_MS && typeof kino.sleep === "function") {
    await kino.sleep(RATE_LIMIT_MS - diff);
  }
  lastRequestAt = Date.now();
}

async function rawFetch(url, options) {
  const opts = options || {};
  const method = String(opts.method || "GET").toUpperCase();
  const host = hostOfUrl(url);
  const headers = Object.assign(
    {
      Accept: opts.accept || "application/json",
      "Accept-Language": "es-CO,es;q=0.9,en-US;q=0.7",
      "User-Agent": BROWSER_USER_AGENT,
    },
    opts.headers || {}
  );
  // IMPORTANTE: Kino sobrepone sendHeaders.Cookie cuando cookies !== false.
  // Para cuentas aisladas enviamos `cookies: false` y `Cookie` en mayúscula.
  const useJarCookies = opts.cookies === true;
  if (opts.jar && !useJarCookies) {
    const cookieStr = buildCookieHeader(opts.jar, host);
    if (cookieStr) headers.Cookie = cookieStr;
  }
  if (opts.body && !headers["content-type"] && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const maxAttempts = method === "GET" ? MAX_GET_RETRIES + 1 : 1;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await waitRateLimit();
    try {
      const fetchOpts = {
        method,
        headers,
        body: opts.body,
        cookies: useJarCookies,
      };
      if (opts.redirect) fetchOpts.redirect = opts.redirect;
      const res = await kino.fetch(url, fetchOpts);
      const setCookie = readHeader(res.headers, "set-cookie");
      if (opts.jar && setCookie) {
        const parsed = parseSetCookieHeader(setCookie);
        if (parsed.length > 0) applyCookiesToJar(opts.jar, host, parsed);
      }
      if (
        method === "GET" &&
        attempt < maxAttempts - 1 &&
        (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)
      ) {
        if (typeof kino.sleep === "function") await kino.sleep(250);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (method === "GET" && attempt < maxAttempts - 1) {
        if (typeof kino.sleep === "function") await kino.sleep(200);
        continue;
      }
    }
  }
  throw lastErr || new Error("Network error");
}

function classifyHttpFailure(status, headers, bodyText) {
  const cfMitigated = String(readHeader(headers, "cf-mitigated") || "").toLowerCase();
  const body = String(bodyText || "");
  if (
    cfMitigated.includes("challenge") ||
    ((status === 403 || status === 503) &&
      /just a moment|cdn-cgi\/challenge-platform|cf-turnstile|turnstile/i.test(body))
  ) {
    return { status: "needs_verification", errorCode: "cloudflare_challenge" };
  }
  if (status === 401) {
    return { status: "needs_login", errorCode: "auth_required" };
  }
  if (status === 429) {
    return { status: "site_error", errorCode: "rate_limited" };
  }
  if (status >= 500 || status === 0) {
    return { status: "site_error", errorCode: "site_unavailable" };
  }
  if (status === 403) {
    return { status: "needs_verification", errorCode: "access_challenge" };
  }
  return { status: "site_error", errorCode: "http_" + status };
}

async function readJsonSafe(res) {
  const text = await res.text();
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

// ---------------------------------------------------------------------------
// Adaptador unificado OlympusScan (olympusxyz.com + zonaolympus)
// ---------------------------------------------------------------------------
function siteOf(siteId) {
  return SITES[normalizeSiteId(siteId)];
}

function parseUserPayload(json) {
  if (!json || typeof json !== "object") return null;
  const user =
    json.data !== undefined && json.data !== null
      ? json.data
      : json.user !== undefined && json.user !== null
        ? json.user
        : json;
  if (!user || typeof user !== "object" || Array.isArray(user)) return null;
  if (user.guest === true || user.authenticated === false || user.is_guest === true) return null;

  // OlympusScan (/_nuxt/juBAQsh-.js) valida la sesión con `!!json.data` y lee `json.data.name`,
  // sin exigir necesariamente un campo `id`.
  const nameVal = user.name || user.username || user.display_name || user.nick || user.nickname || "";
  const hasId = user.id !== null && user.id !== undefined && user.id !== "";
  const hasEmail = typeof user.email === "string" && user.email.includes("@");
  if (!nameVal && !hasId && !hasEmail) return null;

  const displayName = nameVal
    ? String(nameVal).trim().slice(0, 60)
    : hasEmail
      ? String(user.email.split("@")[0]).trim().slice(0, 60)
      : "Usuario " + String(user.id);

  return {
    remoteUserId: hasId ? String(user.id) : null,
    displayName: displayName || null,
  };
}

function safeShapeKeys(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return typeof json;
  const top = Object.keys(json).slice(0, 6);
  if (json.data && typeof json.data === "object" && !Array.isArray(json.data)) {
    const inner = Object.keys(json.data).slice(0, 6).join(",");
    return top.join(",") + " data[" + inner + "]";
  }
  return top.join(",");
}

function safeClearKinoCookies() {
  try {
    if (typeof kino !== "undefined" && kino.cookies && typeof kino.cookies.clear === "function") {
      kino.cookies.clear();
    }
  } catch {
    // No bloquear.
  }
}

function harvestKinoCookies(url, jar, targetHost) {
  const found = [];
  try {
    if (typeof kino !== "undefined" && kino.cookies && typeof kino.cookies.get === "function") {
      for (let i = 0; i < OLYMPUS_COOKIE_NAMES.length; i++) {
        const name = OLYMPUS_COOKIE_NAMES[i];
        const val = kino.cookies.get(url, name);
        if (val) found.push({ name, value: String(val) });
      }
    }
  } catch {
    // No bloquear.
  }
  if (found.length > 0) applyCookiesToJar(jar, targetHost, found);
  return found.length;
}

async function syncSso(site, jar) {
  if (!site || site.authHost === site.appHost) return "skipped";
  try {
    const codeRes = await rawFetch("https://" + site.authHost + "/api/sso/code", {
      method: "POST",
      jar,
      cookies: false,
      headers: { Origin: "https://" + site.authHost, Referer: "https://" + site.authHost + "/" },
    });
    const codeData = await readJsonSafe(codeRes);
    const code = codeData.json && (codeData.json.code || (codeData.json.data && codeData.json.data.code));
    if (!code) {
      return "http_" + codeRes.status + "_no_code";
    }
    const consumeUrl =
      "https://" +
      site.appHost +
      "/api/sso/consume?code=" +
      encodeURIComponent(String(code)) +
      "&to=" +
      encodeURIComponent("/");
    // En Kino real `res.headers` omite `set-cookie`, así que solo durante
    // sso/consume habilitamos el jar temporal y enseguida lo cosechamos y limpiamos.
    safeClearKinoCookies();
    const consumeRes = await rawFetch(consumeUrl, {
      method: "GET",
      jar,
      cookies: true,
      accept: "text/html,application/json",
    });
    const harvested = harvestKinoCookies("https://" + site.appHost + "/", jar, site.appHost);
    safeClearKinoCookies();
    return harvested > 0 ? "ok_captured" : "http_" + consumeRes.status;
  } catch {
    safeClearKinoCookies();
    return "error";
  }
}

async function probeUserHost(host, jar) {
  try {
    const res = await rawFetch("https://" + host + "/api/user", {
      method: "GET",
      jar,
      cookies: false,
      accept: "application/json",
    });
    const { text, json } = await readJsonSafe(res);
    if (res.status !== 200) {
      const failure = classifyHttpFailure(res.status, res.headers, text);
      return {
        ok: false,
        status: failure.status,
        errorCode: failure.errorCode,
        displayName: null,
        remoteUserId: null,
        httpLabel: "HTTP " + res.status + " (" + failure.errorCode + ")",
      };
    }
    const parsed = parseUserPayload(json);
    if (!parsed) {
      return {
        ok: false,
        status: "needs_login",
        errorCode: "guest_session",
        displayName: null,
        remoteUserId: null,
        httpLabel: "HTTP 200 (invitado: " + safeShapeKeys(json).slice(0, 32) + ")",
      };
    }
    return {
      ok: true,
      status: "connected",
      errorCode: null,
      displayName: parsed.displayName,
      remoteUserId: parsed.remoteUserId,
      httpLabel: "HTTP 200 (ok)",
    };
  } catch {
    return {
      ok: false,
      status: "site_error",
      errorCode: "network_error",
      displayName: null,
      remoteUserId: null,
      httpLabel: "network_error",
    };
  }
}

async function validateSession(siteId, jar) {
  const site = siteOf(siteId);
  const authCheck = await probeUserHost(site.authHost, jar);
  if (authCheck.ok) {
    return Object.assign({}, authCheck, {
      authStatus: authCheck.httpLabel,
      appStatus: "pending",
    });
  }
  // Fallback: si el usuario quedó autenticado en zonaolympus, probar allí también.
  const appCheck =
    site.appHost !== site.authHost
      ? await probeUserHost(site.appHost, jar)
      : authCheck;
  if (appCheck.ok) {
    return Object.assign({}, appCheck, {
      authStatus: authCheck.httpLabel,
      appStatus: appCheck.httpLabel,
    });
  }
  return Object.assign({}, authCheck, {
    authStatus: authCheck.httpLabel,
    appStatus: appCheck.httpLabel,
  });
}

function normalizeSeriesItem(raw, appHost, fallbackType) {
  if (!raw || typeof raw !== "object") return null;
  const slug = cleanSlug(raw.slug || (raw.series && raw.series.slug) || "");
  if (!slug) return null;
  const type = normalizeType(raw.type || (raw.series && raw.series.type) || fallbackType);
  const title = String(raw.name || raw.title || (raw.series && raw.series.name) || slug).trim();
  const coverUrl = normalizeCoverUrl(raw.cover || (raw.series && raw.series.cover) || "", appHost);
  const statusName = raw.status && typeof raw.status === "object" ? String(raw.status.name || "") : "";
  const chapterCount = Number(raw.chapter_count || (raw.series && raw.series.chapter_count) || 0);
  const latestCh =
    Array.isArray(raw.last_chapters) && raw.last_chapters[0] ? String(raw.last_chapters[0].name || "") : "";
  const item = {
    id: Number(raw.id || (raw.series && raw.series.id) || 0),
    slug,
    title,
    type,
    coverUrl,
    statusName,
    chapterCount,
    latestChapter: latestCh,
    updatedAt: raw.updated_at || raw.published_at || "",
  };
  indexItem(item);
  return item;
}

async function fetchNewChapters(siteId, page, jar) {
  const site = siteOf(siteId);
  const p = Math.max(1, Number(page) || 1);
  const res = await rawFetch("https://" + site.appHost + "/api/new-chapters?page=" + p, {
    method: "GET",
    jar,
  });
  if (res.status !== 200) return { items: [], hasMore: false, page: p };
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || (Array.isArray(json) ? json : []);
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, "comic");
    if (it) items.push(it);
  }
  const lastPage = json && Number(json.last_page) ? Number(json.last_page) : null;
  const hasMore = lastPage !== null ? p < lastPage : items.length > 0;
  return { items, hasMore, page: p };
}

async function fetchGenres(siteId) {
  const site = siteOf(siteId);
  const res = await rawFetch("https://" + site.appHost + "/api/genres-statuses", { method: "GET" });
  if (res.status !== 200) return [];
  const { json } = await readJsonSafe(res);
  const list = (json && Array.isArray(json.genres) && json.genres) || [];
  return list
    .filter((g) => g && g.id !== undefined && g.name)
    .map((g) => ({ id: Number(g.id), name: String(g.name).trim() }));
}

async function fetchSeriesListForSearch(siteId) {
  if (runtime.seriesListLoaded && runtime.seriesList.length > 0) return runtime.seriesList;
  const site = siteOf(siteId);
  const res = await rawFetch("https://" + site.appHost + "/api/series/list", { method: "GET" });
  if (res.status !== 200) return [];
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || [];
  const parsed = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, "comic");
    if (it) parsed.push(it);
  }
  runtime.seriesList = parsed;
  runtime.seriesListLoaded = true;
  return parsed;
}

async function fetchCatalog(siteId, opts, jar) {
  const site = siteOf(siteId);
  const type = normalizeType(opts.type);
  const page = Math.max(1, Number(opts.page) || 1);
  const direction = opts.direction === "desc" ? "desc" : "asc";
  const genreId = opts.genreId ? Number(opts.genreId) : null;
  const query = String(opts.query || "").trim().toLowerCase();

  if (query) {
    const all = await fetchSeriesListForSearch(siteId);
    const filtered = all.filter((item) => {
      if (type && item.type !== type) return false;
      return item.title.toLowerCase().includes(query) || item.slug.toLowerCase().includes(query);
    });
    const perPage = 16;
    const lastPage = Math.max(1, Math.ceil(filtered.length / perPage));
    const safePage = Math.min(page, lastPage);
    const start = (safePage - 1) * perPage;
    return {
      items: filtered.slice(start, start + perPage),
      page: safePage,
      lastPage,
      hasMore: safePage < lastPage,
    };
  }

  let url =
    "https://" +
    site.appHost +
    "/api/series?page=" +
    page +
    "&direction=" +
    direction +
    "&type=" +
    encodeURIComponent(type);
  if (genreId) url += "&genres=" + encodeURIComponent(String(genreId));

  const res = await rawFetch(url, { method: "GET", jar });
  if (res.status !== 200) throw makeKinoError("unavailable", "HTTP " + res.status);
  const { json } = await readJsonSafe(res);
  const bucket =
    (json && json.data && json.data.series) ||
    (json && json.series) ||
    (json && json.data) ||
    json ||
    {};
  const arr = Array.isArray(bucket.data) ? bucket.data : Array.isArray(bucket) ? bucket : [];
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, type);
    if (it) items.push(it);
  }
  const lastPage = Number(bucket.last_page) || page;
  return {
    items,
    page: Number(bucket.current_page) || page,
    lastPage,
    hasMore: (Number(bucket.current_page) || page) < lastPage && items.length > 0,
  };
}

function parseNuxtSynopsisAndGenres(html, appHost) {
  const result = { summary: "", genres: [], coverUrl: "" };
  const descMatch = String(html || "").match(/<meta[^>]*name="description"[^>]*content="([^"]+)"/i);
  if (descMatch) result.summary = cleanText(descMatch[1], 360);
  const nuxtMatch = String(html || "").match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nuxtMatch) return result;
  try {
    const arr = JSON.parse(nuxtMatch[1]);
    if (!Array.isArray(arr)) return result;
    const deref = (val) => (typeof val === "number" && val >= 0 && val < arr.length ? arr[val] : val);
    for (let i = 0; i < arr.length; i++) {
      const obj = arr[i];
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
      if ("summary" in obj && "cover" in obj && "genres" in obj) {
        const s = deref(obj.summary);
        if (typeof s === "string" && s.trim()) result.summary = cleanText(s, 420);
        const c = deref(obj.cover);
        if (typeof c === "string") result.coverUrl = normalizeCoverUrl(c, appHost);
        const gArr = deref(obj.genres);
        if (Array.isArray(gArr)) {
          const names = [];
          for (let j = 0; j < gArr.length && names.length < 8; j++) {
            const gObj = deref(gArr[j]);
            const gName = gObj && typeof gObj === "object" ? deref(gObj.name) : gObj;
            if (typeof gName === "string" && gName.trim()) names.push(gName.trim());
          }
          result.genres = names;
        }
        break;
      }
    }
  } catch {
    // Mantener meta description.
  }
  return result;
}

async function fetchSeriesChaptersPage(siteId, series, page, direction, jar) {
  const site = siteOf(siteId);
  const slug = cleanSlug(series.slug);
  const type = normalizeType(series.type);
  const dir = direction === "asc" ? "asc" : "desc";
  const p = Math.max(1, Number(page) || 1);
  const url =
    "https://" +
    site.appHost +
    "/api/series/" +
    encodeURIComponent(slug) +
    "/chapters?page=" +
    p +
    "&direction=" +
    dir +
    "&type=" +
    encodeURIComponent(type);
  const chRes = await rawFetch(url, { method: "GET", jar });
  if (chRes.status !== 200) return { chapters: [], page: p, lastPage: p, total: 0, hasMore: false };
  const { json } = await readJsonSafe(chRes);
  const arr = (json && Array.isArray(json.data) && json.data) || [];
  const chapters = arr.map((c) => ({
    id: Number(c.id) || 0,
    name: String(c.name || ""),
    publishedAt: shortDate(c.published_at || ""),
    readByAuth: Boolean(c.read_by_auth),
  }));
  const meta = (json && json.meta) || {};
  const lastPage = Number(meta.last_page) || p;
  const total = Number(meta.total) || chapters.length;
  return {
    chapters,
    page: p,
    lastPage,
    total,
    hasMore: p < lastPage && chapters.length > 0,
  };
}

async function fetchSeriesDetailParallel(siteId, series, direction, jar) {
  const site = siteOf(siteId);
  const slug = cleanSlug(series.slug);
  const type = normalizeType(series.type);
  const cacheKey = type + ":" + slug;
  const needHtml = runtime.seriesDetailCacheKey !== cacheKey;

  // Ejecutar peticiones independientes EN PARALELO para reducir la espera al mínimo.
  const tasks = [
    fetchSeriesChaptersPage(siteId, series, 1, direction, jar),
    rawFetch("https://" + site.appHost + "/api/series/" + encodeURIComponent(slug) + "/status", {
      method: "GET",
      jar,
    }).catch(() => null),
    needHtml
      ? rawFetch(
          "https://" + site.appHost + "/series/" + encodeURIComponent(seriesPathSlug(type, slug)),
          { method: "GET", jar, accept: "text/html" }
        ).catch(() => null)
      : Promise.resolve(null),
  ];

  const [chData, stRes, htmlRes] = await Promise.all(tasks);

  let status = { bookmarked: false, liked: false };
  let statusLoaded = false;
  if (stRes && stRes.status === 200) {
    try {
      const { json } = await readJsonSafe(stRes);
      const d = (json && json.data) || json || {};
      status = { bookmarked: Boolean(d.bookmarked), liked: Boolean(d.liked) };
      statusLoaded = true;
    } catch {
      // Sin bloquear detalle.
    }
  }

  let detail =
    runtime.seriesDetailCacheKey === cacheKey && runtime.seriesDetail
      ? runtime.seriesDetail
      : {
          id: series.id || 0,
          slug,
          title: series.title || slug,
          type,
          coverUrl: series.coverUrl || "",
          summary: "",
          genres: [],
        };

  if (htmlRes && htmlRes.status === 200) {
    try {
      const html = await htmlRes.text();
      const extra = parseNuxtSynopsisAndGenres(html, site.appHost);
      detail.summary = extra.summary;
      detail.genres = extra.genres;
      if (!detail.coverUrl && extra.coverUrl) detail.coverUrl = extra.coverUrl;
    } catch {
      // Sinopsis opcional.
    }
  }

  return {
    detail,
    cacheKey,
    chapters: chData.chapters,
    page: chData.page,
    lastPage: chData.lastPage,
    total: chData.total,
    hasMore: chData.hasMore,
    status,
    statusLoaded,
  };
}

async function fetchChapterPages(siteId, series, chapter, jar, lang) {
  const site = siteOf(siteId);
  const slug = cleanSlug(series.slug);
  const type = normalizeType(series.type);
  const chSegment = encodeURIComponent(String(chapter.name || chapter.id));
  const url =
    "https://" + site.appHost + "/series/" + encodeURIComponent(seriesPathSlug(type, slug)) + "/capitulo/" + chSegment;

  try {
    const res = await rawFetch(url, { method: "GET", jar, accept: "text/html" });
    if (res.status !== 200) {
      return {
        pages: [],
        notice: tr(
          lang,
          "Toca Leer en ventana web para abrir este capítulo con tu sesión.",
          "Tap Read in web window to open this chapter with your session."
        ),
      };
    }
    const html = await res.text();
    const nuxtMatch = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    const pages = [];
    if (nuxtMatch) {
      try {
        const arr = JSON.parse(nuxtMatch[1]);
        const deref = (v) => (typeof v === "number" && v >= 0 && v < arr.length ? arr[v] : v);
        for (let i = 0; i < arr.length; i++) {
          const obj = arr[i];
          if (obj && typeof obj === "object" && !Array.isArray(obj) && "pages" in obj) {
            const pArr = deref(obj.pages);
            if (Array.isArray(pArr)) {
              for (let j = 0; j < pArr.length; j++) {
                const val = deref(pArr[j]);
                if (typeof val !== "string" || /\/cp\/cp-\d+\.jpg/i.test(val)) continue;
                const full = normalizeCoverUrl(val, site.appHost);
                if (full && !pages.includes(full)) pages.push(full);
              }
            }
            break;
          }
        }
      } catch {
        // Ignorar JSON inesperado.
      }
    }
    if (pages.length === 0) {
      return {
        pages: [],
        notice: tr(
          lang,
          "OlympusScan carga las páginas con su lector web. Toca Leer en ventana web para abrir el capítulo completo.",
          "OlympusScan loads pages through its web reader. Tap Read in web window to open the full chapter."
        ),
      };
    }
    return { pages, notice: null };
  } catch {
    return {
      pages: [],
      notice: tr(
        lang,
        "No se pudieron cargar las páginas ahora. Prueba Leer en ventana web.",
        "Could not load pages right now. Try Read in web window."
      ),
    };
  }
}

async function fetchBookmarksForAccount(siteId, account, page) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) return { items: [], hasMore: false, page: 1 };
  const p = Math.max(1, Number(page) || 1);
  const res = await rawFetch("https://" + site.appHost + "/api/user/bookmarks?page=" + p, {
    method: "GET",
    jar: sess.cookiesByHost,
  });
  if (res.status !== 200) {
    const failure = classifyHttpFailure(res.status, res.headers, await res.text());
    throw makeKinoError(
      failure.status === "needs_login" ? "auth_required" : "unavailable",
      failure.errorCode
    );
  }
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || (Array.isArray(json) ? json : []);
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, "comic");
    if (it) items.push(it);
  }
  const lastPage =
    (json && json.meta && Number(json.meta.last_page)) ||
    (json && Number(json.last_page)) ||
    null;
  const hasMore = lastPage !== null ? p < lastPage : items.length >= 15;
  return { items, hasMore, page: p };
}

async function fetchLikesForAccount(siteId, account, page) {
  if (!account) return { items: [], hasMore: false, page: 1 };
  const all = await getStoredLikes(siteId, account.id);
  const perPage = 16;
  const p = Math.max(1, Number(page) || 1);
  const start = (p - 1) * perPage;
  const slice = all.slice(start, start + perPage);
  for (let i = 0; i < slice.length; i++) {
    indexItem(slice[i]);
  }
  return {
    items: slice,
    hasMore: start + perPage < all.length,
    page: p,
  };
}

function normalizeHistoryEntry(r, appHost, kindHint) {
  if (!r || typeof r !== "object") return null;
  const type = normalizeType(
    r.type ||
      (r.novel_slug || r.novel_name ? "novel" : "") ||
      (r.series && r.series.type) ||
      kindHint
  );
  const isNovel = type === "novel";
  const slug = cleanSlug(
    (isNovel ? r.novel_slug : r.comic_slug) ||
      r.series_slug ||
      (r.series && r.series.slug) ||
      r.slug ||
      ""
  );
  const title = String(
    (isNovel ? r.novel_name : r.comic_name) ||
      r.series_name ||
      (r.series && r.series.name) ||
      r.title ||
      slug
  ).trim();
  const coverRaw =
    (isNovel ? r.novel_cover : r.comic_cover) ||
    r.cover ||
    (r.series && r.series.cover) ||
    "";
  const sortKey = String(r.created_at || r.read_at || r.updated_at || "");
  const item = {
    chapterId: Number(r.chapter_id || r.id || 0),
    seriesId: Number(
      (isNovel ? r.novel_id : r.comic_id) ||
        r.series_id ||
        (r.series && r.series.id) ||
        0
    ),
    slug,
    seriesSlug: slug,
    title: title || slug,
    seriesTitle: title || slug,
    chapterName: String(r.chapter_name || r.name || ""),
    type,
    coverUrl: normalizeCoverUrl(coverRaw, appHost),
    readAt: shortDate(sortKey),
    sortKey,
  };
  if (slug) indexItem(item);
  return item;
}

async function fetchHistoryKindPage(site, sess, kind, page) {
  const path = kind === "novel" ? "/api/user/novel-chapters" : "/api/user/comic-chapters";
  const res = await rawFetch("https://" + site.appHost + path + "?page=" + page, {
    method: "GET",
    jar: sess.cookiesByHost,
  });
  if (res.status !== 200) {
    const failure = classifyHttpFailure(res.status, res.headers, await res.text());
    return {
      ok: false,
      failure,
      items: [],
      hasMore: false,
    };
  }
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || (Array.isArray(json) ? json : []);
  const items = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeHistoryEntry(arr[i], site.appHost, kind);
    if (it) items.push(it);
  }
  const lastPage =
    (json && json.meta && Number(json.meta.last_page)) ||
    (json && Number(json.last_page)) ||
    null;
  const hasMore = lastPage !== null ? page < lastPage : items.length >= 15;
  return { ok: true, failure: null, items, hasMore };
}

async function fetchHistoryForAccount(siteId, account, kind, page) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) return { items: [], hasMore: false, page: 1 };
  const p = Math.max(1, Number(page) || 1);
  const normKind = kind === "comic" || kind === "novel" ? kind : "all";

  // OlympusScan guarda el historial en /api/user/comic-chapters y /api/user/novel-chapters.
  const kinds = normKind === "all" ? ["comic", "novel"] : [normKind];
  const results = await Promise.all(kinds.map((k) => fetchHistoryKindPage(site, sess, k, p)));
  const succeeded = results.filter((r) => r.ok);
  if (succeeded.length === 0) {
    const firstFail = results[0] && results[0].failure;
    throw makeKinoError(
      firstFail && firstFail.status === "needs_login" ? "auth_required" : "unavailable",
      (firstFail && firstFail.errorCode) || "unavailable"
    );
  }

  let merged = [];
  let hasMore = false;
  for (let i = 0; i < succeeded.length; i++) {
    merged = merged.concat(succeeded[i].items);
    if (succeeded[i].hasMore) hasMore = true;
  }
  merged = dedupeByKey(
    [],
    merged,
    (it) => it.type + ":" + String(it.chapterId || it.chapterName) + ":" + it.seriesSlug
  );
  merged.sort((a, b) => String(b.sortKey || "").localeCompare(String(a.sortKey || "")));
  return { items: merged, hasMore, page: p };
}

async function postBookmark(siteId, account, seriesId, active, type) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) throw makeKinoError("auth_required", "auth_required");
  const path = active ? "/api/series/bookmark" : "/api/series/bookmark/remove";
  const res = await rawFetch("https://" + site.appHost + path, {
    method: "POST",
    jar: sess.cookiesByHost,
    headers: { origin: "https://" + site.appHost },
    body: JSON.stringify({ id: Number(seriesId), type: normalizeType(type) }),
  });
  return res.status >= 200 && res.status < 300;
}

async function postLike(siteId, account, seriesId, active, type) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) throw makeKinoError("auth_required", "auth_required");
  const path = active ? "/api/series/like" : "/api/series/unlike";
  const res = await rawFetch("https://" + site.appHost + path, {
    method: "POST",
    jar: sess.cookiesByHost,
    headers: { origin: "https://" + site.appHost },
    body: JSON.stringify({ id: Number(seriesId), type: normalizeType(type) }),
  });
  return res.status >= 200 && res.status < 300;
}

async function postChapterRead(siteId, account, chapterId, type) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) throw makeKinoError("auth_required", "auth_required");
  const res = await rawFetch("https://" + site.appHost + "/api/chapters/read", {
    method: "POST",
    jar: sess.cookiesByHost,
    headers: { origin: "https://" + site.appHost },
    body: JSON.stringify({ chapter_id: Number(chapterId), type: normalizeType(type) }),
  });
  return res.status >= 200 && res.status < 300;
}

// ---------------------------------------------------------------------------
// Puerta del protocolo `mangaAccounts` (NUNCA expone cookies ni tokens)
// ---------------------------------------------------------------------------
function sanitizeAccount(acc) {
  return {
    id: String(acc.id),
    siteId: normalizeSiteId(acc.siteId),
    displayName: String(acc.displayName),
    status: String(acc.status),
    lastValidatedAt: acc.lastValidatedAt || null,
    lastErrorCode: acc.lastErrorCode || null,
  };
}

export async function proto_mangaAccounts_listAccounts(arg) {
  const accounts = await getAccountsIndex();
  const filterSite = arg && arg.siteId ? normalizeSiteId(String(arg.siteId)) : null;
  return accounts
    .filter((a) => !filterSite || normalizeSiteId(a.siteId) === filterSite)
    .map(sanitizeAccount);
}

export async function proto_mangaAccounts_getLibrary(arg) {
  const accountId = arg && arg.accountId ? String(arg.accountId) : "";
  const accounts = await getAccountsIndex();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw makeKinoError("not_found", "Cuenta no encontrada");
  const res = await fetchBookmarksForAccount(acc.siteId, acc, (arg && arg.page) || 1);
  return res.items.map((it) => ({
    id: Number(it.id) || 0,
    slug: String(it.slug),
    title: String(it.title),
    type: String(it.type),
    coverUrl: it.coverUrl || null,
    updatedAt: it.updatedAt || null,
  }));
}

export async function proto_mangaAccounts_getHistory(arg) {
  const accountId = arg && arg.accountId ? String(arg.accountId) : "";
  const accounts = await getAccountsIndex();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw makeKinoError("not_found", "Cuenta no encontrada");
  const res = await fetchHistoryForAccount(
    acc.siteId,
    acc,
    (arg && arg.kind) || "all",
    (arg && arg.page) || 1
  );
  return res.items.map((it) => ({
    chapterId: Number(it.chapterId) || 0,
    seriesId: Number(it.seriesId) || 0,
    seriesSlug: String(it.seriesSlug),
    seriesTitle: String(it.seriesTitle),
    chapterName: String(it.chapterName),
    type: String(it.type),
    readAt: it.readAt || null,
  }));
}

export async function proto_mangaAccounts_markChapterRead(arg) {
  const accountId = arg && arg.accountId ? String(arg.accountId) : "";
  const chapterId = Number(arg && arg.chapterId) || 0;
  const accounts = await getAccountsIndex();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw makeKinoError("not_found", "Cuenta no encontrada");
  if (!chapterId) throw makeKinoError("unavailable", "Falta el identificador del capítulo");
  const ok = await postChapterRead(acc.siteId, acc, chapterId, (arg && arg.type) || "comic");
  return {
    ok,
    message: ok ? "Capítulo marcado como leído." : "No se pudo actualizar el capítulo.",
  };
}

export async function proto_mangaAccounts_setBookmark(arg) {
  const accountId = arg && arg.accountId ? String(arg.accountId) : "";
  const seriesId = Number(arg && arg.seriesId) || 0;
  const active = Boolean(arg && arg.active);
  const accounts = await getAccountsIndex();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw makeKinoError("not_found", "Cuenta no encontrada");
  if (!seriesId) throw makeKinoError("unavailable", "Falta el identificador de la serie");
  const ok = await postBookmark(acc.siteId, acc, seriesId, active, (arg && arg.type) || "comic");
  return {
    ok,
    message: ok
      ? active
        ? "Serie agregada a favoritos."
        : "Serie quitada de favoritos."
      : "No se pudo actualizar favoritos.",
  };
}

// ---------------------------------------------------------------------------
// Estado inicial y carga rápida en paralelo
// ---------------------------------------------------------------------------
function makeDefaultState(siteId) {
  return {
    tab: "home",
    siteTab: "catalog",
    activeSiteId: normalizeSiteId(siteId),
    route: "tabs",
    catalogType: "comic",
    catalogDir: "asc",
    selectedGenreId: null,
    searchQuery: "",
    selectedSeries: null,
    chaptersDir: "desc",
    selectedChapter: null,
    showAdvanced: false,
    errorText: null,
  };
}

function normalizeState(raw, fallbackSiteId) {
  const base = makeDefaultState(fallbackSiteId);
  if (!raw || typeof raw !== "object") return base;
  return {
    tab: raw.tab === "site" || raw.tab === "settings" ? raw.tab : "home",
    siteTab:
      raw.siteTab === "bookmarks" || raw.siteTab === "likes" || raw.siteTab === "history"
        ? raw.siteTab
        : "catalog",
    activeSiteId: normalizeSiteId(raw.activeSiteId || base.activeSiteId),
    route: raw.route === "series" || raw.route === "reader" ? raw.route : "tabs",
    catalogType: normalizeType(raw.catalogType),
    catalogDir: raw.catalogDir === "desc" ? "desc" : "asc",
    selectedGenreId: raw.selectedGenreId ? Number(raw.selectedGenreId) : null,
    searchQuery: typeof raw.searchQuery === "string" ? raw.searchQuery.slice(0, 120) : "",
    selectedSeries: raw.selectedSeries && typeof raw.selectedSeries === "object" ? raw.selectedSeries : null,
    chaptersDir: raw.chaptersDir === "asc" ? "asc" : "desc",
    selectedChapter: raw.selectedChapter && typeof raw.selectedChapter === "object" ? raw.selectedChapter : null,
    showAdvanced: Boolean(raw.showAdvanced),
    errorText: typeof raw.errorText === "string" ? raw.errorText.slice(0, 200) : null,
  };
}

async function ensureActiveDataLoaded(state, activeAccount, lang) {
  if (runtime.siteId !== state.activeSiteId) {
    clearSiteRuntimeCache(state.activeSiteId);
  }
  const sess = activeAccount ? await getAccountSession(activeAccount.id) : null;
  const jar = sess ? sess.cookiesByHost : null;

  try {
    if (state.tab === "home" && !runtime.homeLoaded) {
      const res = await fetchNewChapters(state.activeSiteId, 1, jar);
      runtime.newChapters = res.items;
      runtime.homePage = res.page;
      runtime.homeHasMore = res.hasMore;
      runtime.homeLoaded = true;
    }

    if (state.tab === "site" && state.route === "tabs") {
      if (state.siteTab === "catalog") {
        const key = [
          state.activeSiteId,
          state.catalogType,
          state.catalogDir,
          state.selectedGenreId || "",
          state.searchQuery,
        ].join("|");
        const needGenres = !runtime.genresLoaded;
        const needCatalog = !runtime.catalogLoaded || runtime.catalogKey !== key;

        if (needGenres && needCatalog) {
          const [genres, cat] = await Promise.all([
            fetchGenres(state.activeSiteId),
            fetchCatalog(
              state.activeSiteId,
              {
                type: state.catalogType,
                page: 1,
                direction: state.catalogDir,
                genreId: state.selectedGenreId,
                query: state.searchQuery,
              },
              jar
            ),
          ]);
          runtime.genres = genres;
          runtime.genresLoaded = true;
          runtime.catalogItems = cat.items;
          runtime.catalogPage = cat.page;
          runtime.catalogLastPage = cat.lastPage;
          runtime.catalogHasMore = cat.hasMore;
          runtime.catalogKey = key;
          runtime.catalogLoaded = true;
        } else if (needGenres) {
          runtime.genres = await fetchGenres(state.activeSiteId);
          runtime.genresLoaded = true;
        } else if (needCatalog) {
          const cat = await fetchCatalog(
            state.activeSiteId,
            {
              type: state.catalogType,
              page: 1,
              direction: state.catalogDir,
              genreId: state.selectedGenreId,
              query: state.searchQuery,
            },
            jar
          );
          runtime.catalogItems = cat.items;
          runtime.catalogPage = cat.page;
          runtime.catalogLastPage = cat.lastPage;
          runtime.catalogHasMore = cat.hasMore;
          runtime.catalogKey = key;
          runtime.catalogLoaded = true;
        }
      } else if (state.siteTab === "bookmarks") {
        if (activeAccount && activeAccount.status === "connected") {
          if (!runtime.bookmarksLoaded || runtime.bookmarksAccountId !== activeAccount.id) {
            const res = await fetchBookmarksForAccount(state.activeSiteId, activeAccount, 1);
            runtime.bookmarks = res.items;
            runtime.bookmarksPage = res.page;
            runtime.bookmarksHasMore = res.hasMore;
            runtime.bookmarksAccountId = activeAccount.id;
            runtime.bookmarksLoaded = true;
          }
        }
      } else if (state.siteTab === "likes") {
        if (activeAccount && activeAccount.status === "connected") {
          if (!runtime.likesLoaded || runtime.likesAccountId !== activeAccount.id) {
            const res = await fetchLikesForAccount(state.activeSiteId, activeAccount, 1);
            runtime.likes = res.items;
            runtime.likesPage = res.page;
            runtime.likesHasMore = res.hasMore;
            runtime.likesAccountId = activeAccount.id;
            runtime.likesLoaded = true;
          }
        }
      } else if (state.siteTab === "history") {
        if (activeAccount && activeAccount.status === "connected") {
          if (!runtime.historyLoaded || runtime.historyAccountId !== activeAccount.id) {
            const res = await fetchHistoryForAccount(state.activeSiteId, activeAccount, "all", 1);
            runtime.history = res.items;
            runtime.historyPage = res.page;
            runtime.historyHasMore = res.hasMore;
            runtime.historyAccountId = activeAccount.id;
            runtime.historyLoaded = true;
          }
        }
      }
    }

    if (state.route === "series" && state.selectedSeries) {
      const detailKey =
        normalizeType(state.selectedSeries.type) +
        ":" +
        cleanSlug(state.selectedSeries.slug) +
        ":" +
        state.chaptersDir +
        ":" +
        (activeAccount ? activeAccount.id : "guest");
      if (runtime.seriesDetailKey !== detailKey) {
        const loaded = await fetchSeriesDetailParallel(
          state.activeSiteId,
          state.selectedSeries,
          state.chaptersDir,
          jar
        );
        runtime.seriesDetail = loaded.detail;
        runtime.seriesDetailCacheKey = loaded.cacheKey;
        runtime.chapters = loaded.chapters;
        runtime.chaptersPage = loaded.page;
        runtime.chaptersLastPage = loaded.lastPage;
        runtime.chaptersTotal = loaded.total;
        runtime.chaptersHasMore = loaded.hasMore;
        runtime.seriesStatus = loaded.status;
        runtime.seriesDetailKey = detailKey;
        if (activeAccount && activeAccount.status === "connected" && loaded.statusLoaded) {
          await upsertStoredLike(state.activeSiteId, activeAccount.id, loaded.detail, loaded.status.liked);
          runtime.likesLoaded = false;
        }
      }
    }

    if (state.route === "reader" && state.selectedSeries && state.selectedChapter) {
      const chKey = cleanSlug(state.selectedSeries.slug) + ":" + String(state.selectedChapter.id || state.selectedChapter.name);
      if (runtime.chapterPagesKey !== chKey) {
        const loaded = await fetchChapterPages(
          state.activeSiteId,
          state.selectedSeries,
          state.selectedChapter,
          jar,
          lang
        );
        runtime.chapterPages = loaded.pages;
        runtime.chapterPagesNotice = loaded.notice;
        runtime.chapterPagesKey = chKey;
      }
    }
  } catch (err) {
    state.errorText = redactText(
      (err && (err.userMessage || err.message)) ||
        tr(lang, "No se pudo cargar el sitio.", "Could not load site.")
    );
  }
}

// ---------------------------------------------------------------------------
// Modales y botón universal "Cargar más contenido" / "No hay más que mostrar"
// ---------------------------------------------------------------------------
function buildSiteSwitcherDialog(activeSiteId, lang) {
  const buttons = SITE_ORDER.slice(0, 3).map((id) => {
    const s = SITES[id];
    const isActive = id === activeSiteId;
    return {
      label: isActive ? s.name + " ✓" : s.name,
      variant: isActive ? "primary" : "secondary",
      event: "switch_site",
      arg: id,
    };
  });
  return {
    title: tr(lang, "Cambiar sitio", "Switch site"),
    body: tr(
      lang,
      "olympusxyz.com y zonaolympus.unlimitedcalculators.com pertenecen al mismo sitio OlympusScan y comparten cuentas. Al cambiar a otro sitio futuro se limpia el catálogo y la vista actual, conservando tus cookies.",
      "olympusxyz.com and zonaolympus.unlimitedcalculators.com belong to the same OlympusScan site and share accounts. Switching to another future site clears the current view while keeping your cookies."
    ),
    buttons,
  };
}

function buildGenresSheet(selectedGenreId, lang) {
  const items = [
    {
      type: "button",
      label: tr(lang, "Todos los géneros", "All genres"),
      variant: selectedGenreId ? "secondary" : "primary",
      onTap: { event: "pick_genre", arg: "" },
    },
  ];
  const list = runtime.genres.slice(0, 36);
  for (let i = 0; i < list.length; i++) {
    const g = list[i];
    items.push({
      type: "button",
      label: g.name,
      variant: selectedGenreId === g.id ? "primary" : "secondary",
      onTap: { event: "pick_genre", arg: String(g.id) },
    });
  }
  return {
    title: tr(lang, "Filtrar por género", "Filter by genre"),
    body: [{ type: "row", wrap: true, style: { gap: 8 }, children: items }],
  };
}

function buildDeleteConfirmDialog(account, lang) {
  return {
    title: tr(lang, "¿Eliminar esta cuenta?", "Delete this account?"),
    body: tr(
      lang,
      "Se eliminarán la ficha visible y la sesión privada guardada para " + account.displayName + ".",
      "Both the visible card and the stored private session for " + account.displayName + " will be removed."
    ),
    buttons: [
      { label: tr(lang, "Cancelar", "Cancel"), variant: "text", event: "cancel_delete" },
      { label: tr(lang, "Sí, eliminar", "Yes, delete"), variant: "primary", event: "do_delete", arg: account.id },
    ],
  };
}

function buildChapterOpenDialog(series, chapter, activeAccount, lang) {
  const chTitle = tr(lang, "Capítulo ", "Chapter ") + String(chapter.name || chapter.id);
  const buttons = [
    {
      label: tr(lang, "Cancelar", "Cancel"),
      variant: "text",
      event: "noop",
    },
  ];
  if (activeAccount && activeAccount.status === "connected" && Number(chapter.id) > 0) {
    buttons.push({
      label: tr(lang, "Marcar leído", "Mark read"),
      variant: "secondary",
      event: "mark_history_read",
      arg: String(chapter.id) + "|" + normalizeType(series ? series.type : "comic"),
    });
  }
  buttons.push({
    label: tr(lang, "Abrir ventana web", "Open web window"),
    variant: "primary",
    event: "open_chapter_browser",
    arg: String(chapter.id) + "|" + String(chapter.name || chapter.id),
  });
  return {
    title: chTitle,
    body: tr(
      lang,
      "OlympusScan carga las páginas en su lector web. ¿Quieres abrir este capítulo en la ventana web?",
      "OlympusScan loads pages in its web reader. Do you want to open this chapter in the web window?"
    ),
    buttons,
  };
}

function buildDiagDialog(diag, lang) {
  if (!diag) {
    return {
      title: tr(lang, "Diagnóstico de sesión", "Session diagnostics"),
      body: tr(
        lang,
        "Aún no hay intentos registrados. Toca Conectar cuenta para ver los detalles sin exponer cookies.",
        "No attempts recorded yet. Tap Connect account to see details without exposing cookies."
      ),
      buttons: [{ label: tr(lang, "Cerrar", "Close"), variant: "primary", event: "noop" }],
    };
  }
  const cookieText = diag.cookieNames && diag.cookieNames.length > 0
    ? diag.cookieNames.join(", ")
    : tr(lang, "ninguna", "none");
  const lines = [
    tr(lang, "Ventana web: ", "Web window: ") + diag.windowStatus,
    tr(lang, "Host final: ", "Final host: ") + diag.finalHost,
    tr(lang, "Cookies recibidas: ", "Cookies received: ") + cookieText,
    "olympusxyz.com/api/user: " + diag.authStatus,
    "zonaolympus/api/user: " + diag.appStatus,
    "SSO: " + diag.sso,
  ];
  if (diag.note) lines.push(diag.note);
  lines.push(tr(lang, "Hora: ", "Time: ") + diag.at);
  return {
    title: tr(lang, "Diagnóstico (sin secretos)", "Diagnostics (no secrets)"),
    body: lines.join("\n"),
    buttons: [{ label: tr(lang, "Cerrar", "Close"), variant: "primary", event: "noop" }],
  };
}

function buildLoadMoreFooter(hasMore, eventName, lang) {
  if (hasMore) {
    return {
      type: "button",
      label: tr(lang, "Cargar más contenido", "Load more content"),
      variant: "secondary",
      onTap: { event: eventName },
    };
  }
  return {
    type: "button",
    label: tr(lang, "No hay más que mostrar", "Nothing more to show"),
    variant: "text",
    disabled: true,
    onTap: { event: "noop" },
  };
}

// ---------------------------------------------------------------------------
// Componentes visuales de Kino
// ---------------------------------------------------------------------------
function buildSeriesCard(item, lang) {
  const key = indexItem(item);
  const metaParts = [];
  if (item.latestChapter) metaParts.push(tr(lang, "Cap. ", "Ch. ") + item.latestChapter);
  else if (item.chapterCount > 0) metaParts.push(item.chapterCount + " " + tr(lang, "caps.", "ch."));
  if (item.statusName) metaParts.push(item.statusName);

  const children = [];
  if (item.coverUrl) {
    children.push({
      type: "image",
      url: item.coverUrl,
      aspect: "2:3",
      fit: "cover",
      fallback: { type: "icon", name: "bookmark", style: { color: "primary" } },
    });
  } else {
    children.push({ type: "icon", name: "bookmark", style: { color: "primary" } });
  }
  children.push({
    type: "text",
    text: String(item.title || item.slug),
    variant: "body",
    bold: true,
    maxLines: 2,
  });
  if (metaParts.length > 0) {
    children.push({
      type: "text",
      text: metaParts.join(" · "),
      variant: "caption",
      maxLines: 1,
    });
  }
  children.push({
    type: "button",
    label: tr(lang, "Abrir", "Open"),
    variant: "secondary",
    onTap: { event: "open_series", arg: key },
  });

  return {
    type: "card",
    variant: "plain",
    canRequestFocus: true,
    style: { gap: 6 },
    children,
  };
}

function buildTvNotice(lang, isTv) {
  if (!isTv) return null;
  return {
    type: "banner",
    role: "warning",
    title: "",
    text: tr(
      lang,
      "La ventana web en TV es experimental. Si prefieres, conecta tu cuenta desde el celular o usa Opciones avanzadas.",
      "The web window on TV is experimental. If preferred, connect your account from your phone or use Advanced options."
    ),
    dismissible: false,
  };
}

function buildHomeBody(state, site, activeAccount, lang, isTv) {
  const nodes = [];
  const tvNotice = buildTvNotice(lang, isTv);
  if (tvNotice) nodes.push(tvNotice);

  nodes.push({
    type: "card",
    variant: "plain",
    children: [
      {
        type: "listTile",
        title: site.name,
        subtitle: activeAccount
          ? activeAccount.displayName + " · " + statusLabel(activeAccount.status, lang)
          : tr(lang, "Navegación pública · Sin cuenta conectada", "Public browsing · No account connected"),
        leading: { type: "icon", name: "bookmark", style: { color: "primary" } },
      },
      {
        type: "row",
        wrap: true,
        style: { gap: 8 },
        children: [
          {
            type: "button",
            label: tr(lang, "Explorar catálogo", "Browse catalog"),
            variant: "primary",
            autofocus: true,
            onTap: { event: "nav_tab", arg: "site" },
          },
          {
            type: "button",
            label: tr(lang, "Cambiar sitio", "Switch site"),
            variant: "secondary",
            onTap: { event: "open_site_switcher" },
          },
          !activeAccount
            ? {
                type: "button",
                label: tr(lang, "Conectar cuenta", "Connect account"),
                variant: "text",
                onTap: { event: "nav_tab", arg: "settings" },
              }
            : {
                type: "button",
                label: tr(lang, "Favoritos", "Bookmarks"),
                variant: "text",
                onTap: { event: "open_bookmarks_tab" },
              },
        ],
      },
    ],
  });

  if (state.errorText) {
    nodes.push({ type: "banner", role: "warning", title: "", text: state.errorText, dismissible: false });
  }

  nodes.push({
    type: "text",
    text: tr(lang, "Capítulos recientes en " + site.name, "Latest chapters on " + site.name),
    variant: "h3",
    bold: true,
  });

  if (runtime.newChapters.length > 0) {
    nodes.push({
      type: "grid",
      columns: isTv ? 4 : 2,
      style: { gap: 10 },
      children: runtime.newChapters.slice(0, 60).map((it) => buildSeriesCard(it, lang)),
    });
    nodes.push(buildLoadMoreFooter(runtime.homeHasMore, "load_more_home", lang));
  } else {
    nodes.push({
      type: "emptyState",
      icon: "bookmark",
      title: tr(lang, "Sin novedades cargadas", "No recent chapters loaded"),
      text: tr(lang, "Toca Actualizar o entra a Explorar catálogo.", "Tap Refresh or open Browse catalog."),
    });
  }

  return {
    type: "scroll",
    horizontal: false,
    children: [{ type: "col", style: { gap: 12 }, children: nodes }],
  };
}

function buildSiteBody(state, site, activeAccount, lang, isTv) {
  const nodes = [];

  nodes.push({
    type: "row",
    wrap: false,
    style: { gap: 8 },
    children: [
      {
        type: "col",
        weight: 1,
        children: [
          { type: "text", text: site.name, variant: "h3", bold: true, maxLines: 1 },
          {
            type: "text",
            text: activeAccount
              ? activeAccount.displayName + " · " + statusLabel(activeAccount.status, lang)
              : tr(lang, "Modo invitado (catálogo abierto)", "Guest mode (open catalog)"),
            variant: "caption",
            maxLines: 1,
          },
        ],
      },
      {
        type: "button",
        label: tr(lang, "Cambiar sitio", "Switch site"),
        variant: "secondary",
        onTap: { event: "open_site_switcher" },
      },
    ],
  });

  nodes.push({
    type: "tabs",
    key: "site_subtab",
    value: state.siteTab,
    tabs: [
      { value: "catalog", label: tr(lang, "Catálogo", "Catalog") },
      { value: "bookmarks", label: tr(lang, "Favoritos", "Bookmarks") },
      { value: "likes", label: tr(lang, "Me gusta", "Likes") },
      { value: "history", label: tr(lang, "Historial", "History") },
    ],
    onChange: "change_site_tab",
  });

  if (state.errorText) {
    nodes.push({ type: "banner", role: "warning", title: "", text: state.errorText, dismissible: false });
  }

  if (state.siteTab === "catalog") {
    nodes.push({
      type: "textInput",
      key: "search_q",
      label: tr(lang, "Buscar serie", "Search series"),
      hint: tr(lang, "Escribe un título y presiona Buscar", "Type a title and press Search"),
      value: state.searchQuery,
      onSubmit: "submit_search",
    });

    const activeGenre = state.selectedGenreId
      ? runtime.genres.find((g) => g.id === state.selectedGenreId)
      : null;

    nodes.push({
      type: "row",
      wrap: true,
      style: { gap: 8 },
      children: [
        {
          type: "button",
          label: tr(lang, "Buscar", "Search"),
          variant: "primary",
          onTap: { event: "submit_search" },
        },
        {
          type: "button",
          label: state.catalogType === "comic" ? tr(lang, "Cómics ✓", "Comics ✓") : tr(lang, "Cómics", "Comics"),
          variant: state.catalogType === "comic" ? "primary" : "secondary",
          onTap: { event: "set_catalog_type", arg: "comic" },
        },
        {
          type: "button",
          label: state.catalogType === "novel" ? tr(lang, "Novelas ✓", "Novels ✓") : tr(lang, "Novelas", "Novels"),
          variant: state.catalogType === "novel" ? "primary" : "secondary",
          onTap: { event: "set_catalog_type", arg: "novel" },
        },
        {
          type: "button",
          label: activeGenre ? activeGenre.name : tr(lang, "Género", "Genre"),
          variant: activeGenre ? "primary" : "secondary",
          onTap: { event: "open_genres_sheet" },
        },
        state.searchQuery || activeGenre
          ? {
              type: "button",
              label: tr(lang, "Limpiar", "Clear"),
              variant: "text",
              onTap: { event: "clear_filters" },
            }
          : null,
      ].filter(Boolean),
    });

    if (runtime.catalogItems.length > 0) {
      nodes.push({
        type: "grid",
        columns: isTv ? 4 : 2,
        style: { gap: 10 },
        children: runtime.catalogItems.slice(0, 80).map((it) => buildSeriesCard(it, lang)),
      });
      nodes.push(buildLoadMoreFooter(runtime.catalogHasMore, "load_more_catalog", lang));
    } else {
      nodes.push({
        type: "emptyState",
        icon: "search",
        title: tr(lang, "Sin resultados", "No results"),
        text: tr(lang, "Prueba otro título o quita el filtro de género.", "Try another title or clear the genre filter."),
      });
    }
  } else if (state.siteTab === "bookmarks") {
    if (!activeAccount || activeAccount.status !== "connected") {
      nodes.push({
        type: "emptyState",
        icon: "lock",
        title: tr(lang, "Conecta tu cuenta", "Connect your account"),
        text: tr(lang, "Para ver tus favoritos en " + site.name + ", inicia sesión en Ajustes.", "Sign in inside Settings to view your bookmarks on " + site.name + "."),
      });
      nodes.push({
        type: "button",
        label: tr(lang, "Ir a Ajustes", "Go to Settings"),
        variant: "primary",
        onTap: { event: "nav_tab", arg: "settings" },
      });
    } else if (runtime.bookmarks.length === 0) {
      nodes.push({
        type: "emptyState",
        icon: "bookmark",
        title: tr(lang, "Sin favoritos aún", "No bookmarks yet"),
        text: tr(lang, "Entra a cualquier serie del catálogo y toca Guardar favorito.", "Open any series and tap Bookmark."),
      });
    } else {
      nodes.push({
        type: "grid",
        columns: isTv ? 4 : 2,
        style: { gap: 10 },
        children: runtime.bookmarks.slice(0, 80).map((it) => buildSeriesCard(it, lang)),
      });
      nodes.push(buildLoadMoreFooter(runtime.bookmarksHasMore, "load_more_bookmarks", lang));
    }
  } else if (state.siteTab === "likes") {
    if (!activeAccount || activeAccount.status !== "connected") {
      nodes.push({
        type: "emptyState",
        icon: "lock",
        title: tr(lang, "Conecta tu cuenta", "Connect your account"),
        text: tr(
          lang,
          "Inicia sesión en Ajustes para ver tus títulos con Me gusta.",
          "Sign in inside Settings to view your liked titles."
        ),
      });
      nodes.push({
        type: "button",
        label: tr(lang, "Ir a Ajustes", "Go to Settings"),
        variant: "primary",
        onTap: { event: "nav_tab", arg: "settings" },
      });
    } else {
      nodes.push({
        type: "text",
        text: tr(
          lang,
          "OlympusScan no expone una lista remota de Me gusta; Kino guarda aquí por cuenta los títulos que marcas o abres con Me gusta.",
          "OlympusScan does not expose a remote likes list; Kino keeps here per account the titles you like or open while liked."
        ),
        variant: "caption",
      });
      if (runtime.likes.length === 0) {
        nodes.push({
          type: "emptyState",
          icon: "heart",
          title: tr(lang, "Sin Me gusta aún", "No likes yet"),
          text: tr(
            lang,
            "Entra a cualquier serie del catálogo y toca Me gusta para guardarla aquí.",
            "Open any series from the catalog and tap Like to keep it here."
          ),
        });
      } else {
        nodes.push({
          type: "grid",
          columns: isTv ? 4 : 2,
          style: { gap: 10 },
          children: runtime.likes.slice(0, 80).map((it) => buildSeriesCard(it, lang)),
        });
        nodes.push(buildLoadMoreFooter(runtime.likesHasMore, "load_more_likes", lang));
      }
    }
  } else {
    if (!activeAccount || activeAccount.status !== "connected") {
      nodes.push({
        type: "emptyState",
        icon: "lock",
        title: tr(lang, "Conecta tu cuenta", "Connect your account"),
        text: tr(lang, "Inicia sesión en Ajustes para ver tu historial.", "Sign in inside Settings to view your history."),
      });
      nodes.push({
        type: "button",
        label: tr(lang, "Ir a Ajustes", "Go to Settings"),
        variant: "primary",
        onTap: { event: "nav_tab", arg: "settings" },
      });
    } else if (runtime.history.length === 0) {
      nodes.push({
        type: "emptyState",
        icon: "schedule",
        title: tr(lang, "Historial vacío", "No reading history"),
        text: tr(lang, "Los capítulos que marques como leídos aparecerán aquí.", "Chapters you mark as read will appear here."),
      });
    } else {
      for (let i = 0; i < runtime.history.length && i < 60; i++) {
        const h = runtime.history[i];
        const key = indexItem(h);
        const typeLabel = h.type === "novel" ? tr(lang, "Novela", "Novel") : tr(lang, "Cómic", "Comic");
        nodes.push({
          type: "card",
          variant: "plain",
          canRequestFocus: true,
          children: [
            {
              type: "listTile",
              title: h.seriesTitle,
              subtitle:
                typeLabel +
                (h.chapterName ? " · " + tr(lang, "Cap. ", "Ch. ") + h.chapterName : "") +
                (h.readAt ? " · " + h.readAt : ""),
              leading: { type: "icon", name: "bookmark", style: { color: "primary" } },
            },
            {
              type: "row",
              style: { gap: 8 },
              children: [
                {
                  type: "button",
                  label: tr(lang, "Abrir serie", "Open series"),
                  variant: "secondary",
                  onTap: { event: "open_series", arg: key },
                },
                {
                  type: "button",
                  label: tr(lang, "Marcar leído", "Mark read"),
                  variant: "text",
                  onTap: { event: "mark_history_read", arg: h.chapterId + "|" + h.type },
                },
              ],
            },
          ],
        });
      }
      nodes.push(buildLoadMoreFooter(runtime.historyHasMore, "load_more_history", lang));
    }
  }

  return {
    type: "scroll",
    horizontal: false,
    children: [{ type: "col", style: { gap: 12 }, children: nodes }],
  };
}

function buildSeriesBody(state, activeAccount, lang) {
  const detail = runtime.seriesDetail || state.selectedSeries;
  const nodes = [];

  if (!detail) {
    return {
      type: "scroll",
      horizontal: false,
      children: [
        {
          type: "emptyState",
          icon: "bookmark",
          title: tr(lang, "Serie no seleccionada", "No series selected"),
          text: tr(lang, "Vuelve al catálogo para elegir un título.", "Return to the catalog to pick a title."),
        },
      ],
    };
  }

  const headerChildren = [];
  if (detail.coverUrl) {
    headerChildren.push({
      type: "image",
      url: detail.coverUrl,
      aspect: "2:3",
      fit: "cover",
      fallback: { type: "icon", name: "bookmark", style: { color: "primary" } },
    });
  }
  headerChildren.push({ type: "text", text: detail.title, variant: "h3", bold: true });
  if (Array.isArray(detail.genres) && detail.genres.length > 0) {
    headerChildren.push({ type: "text", text: detail.genres.join(" · "), variant: "caption" });
  }
  if (detail.summary) {
    headerChildren.push({ type: "text", text: detail.summary, variant: "body", maxLines: 6 });
  }
  headerChildren.push({
    type: "row",
    wrap: true,
    style: { gap: 8 },
    children: [
      {
        type: "button",
        label: runtime.seriesStatus.bookmarked
          ? tr(lang, "En favoritos ✓", "Bookmarked ✓")
          : tr(lang, "Guardar favorito", "Bookmark"),
        variant: runtime.seriesStatus.bookmarked ? "primary" : "secondary",
        onTap: { event: "toggle_series_bookmark" },
      },
      {
        type: "button",
        label: runtime.seriesStatus.liked
          ? tr(lang, "Me gusta ✓", "Liked ✓")
          : tr(lang, "Me gusta", "Like"),
        variant: runtime.seriesStatus.liked ? "primary" : "secondary",
        onTap: { event: "toggle_series_like" },
      },
      {
        type: "button",
        label:
          state.chaptersDir === "desc"
            ? tr(lang, "Orden: Recientes", "Order: Newest")
            : tr(lang, "Orden: Antiguos", "Order: Oldest"),
        variant: "text",
        onTap: { event: "toggle_chapters_dir" },
      },
    ],
  });

  if (!activeAccount || activeAccount.status !== "connected") {
    headerChildren.push({
      type: "text",
      text: tr(lang, "Inicia sesión en Ajustes para guardar favoritos o marcar capítulos.", "Sign in inside Settings to bookmark series or mark chapters read."),
      variant: "caption",
    });
  }

  nodes.push({ type: "card", variant: "plain", style: { gap: 10 }, children: headerChildren });

  if (state.errorText) {
    nodes.push({ type: "banner", role: "warning", title: "", text: state.errorText, dismissible: false });
  }

  nodes.push({
    type: "text",
    text: tr(lang, "Capítulos", "Chapters") + (runtime.chaptersTotal > 0 ? " (" + runtime.chaptersTotal + ")" : ""),
    variant: "h3",
    bold: true,
  });

  if (runtime.chapters.length === 0) {
    nodes.push({
      type: "emptyState",
      icon: "list",
      title: tr(lang, "Sin capítulos disponibles", "No chapters available"),
      text: tr(lang, "Toca Actualizar para reintentar.", "Tap Refresh to retry."),
    });
  } else {
    for (let i = 0; i < runtime.chapters.length && i < 120; i++) {
      const ch = runtime.chapters[i];
      nodes.push({
        type: "card",
        variant: "plain",
        canRequestFocus: true,
        children: [
          {
            type: "row",
            wrap: false,
            style: { gap: 8 },
            children: [
              {
                type: "col",
                weight: 1,
                children: [
                  {
                    type: "text",
                    text: tr(lang, "Capítulo ", "Chapter ") + ch.name + (ch.readByAuth ? " ✓" : ""),
                    variant: "body",
                    bold: true,
                  },
                  ch.publishedAt ? { type: "text", text: ch.publishedAt, variant: "caption" } : null,
                ].filter(Boolean),
              },
              {
                type: "button",
                label: tr(lang, "Leer", "Read"),
                variant: "primary",
                onTap: { event: "open_chapter", arg: String(ch.id) + "|" + ch.name },
              },
            ],
          },
        ],
      });
    }
    nodes.push(buildLoadMoreFooter(runtime.chaptersHasMore, "load_more_chapters", lang));
  }

  return {
    type: "scroll",
    horizontal: false,
    children: [{ type: "col", style: { gap: 12 }, children: nodes }],
  };
}

function buildReaderBody(state, lang) {
  const ch = state.selectedChapter;
  const s = runtime.seriesDetail || state.selectedSeries;
  const nodes = [];

  nodes.push({
    type: "card",
    variant: "plain",
    children: [
      {
        type: "text",
        text: (s ? s.title + " · " : "") + tr(lang, "Capítulo ", "Chapter ") + (ch ? ch.name : ""),
        variant: "body",
        bold: true,
      },
      {
        type: "row",
        wrap: true,
        style: { gap: 8 },
        children: [
          {
            type: "button",
            label: tr(lang, "Leer en ventana web", "Read in web window"),
            variant: "primary",
            autofocus: true,
            onTap: { event: "open_chapter_browser" },
          },
          {
            type: "button",
            label: tr(lang, "Marcar leído", "Mark read"),
            variant: "secondary",
            onTap: { event: "mark_current_chapter_read" },
          },
          {
            type: "button",
            label: tr(lang, "Anterior", "Prev"),
            variant: "text",
            onTap: { event: "reader_step", arg: "prev" },
          },
          {
            type: "button",
            label: tr(lang, "Siguiente", "Next"),
            variant: "text",
            onTap: { event: "reader_step", arg: "next" },
          },
        ],
      },
    ],
  });

  if (runtime.chapterPagesNotice) {
    nodes.push({ type: "banner", role: "info", title: "", text: runtime.chapterPagesNotice, dismissible: false });
  }

  for (let i = 0; i < runtime.chapterPages.length; i++) {
    nodes.push({
      type: "image",
      url: runtime.chapterPages[i],
      fit: "contain",
      fallback: { type: "icon", name: "bookmark" },
    });
  }

  return {
    type: "scroll",
    horizontal: false,
    children: [{ type: "col", style: { gap: 10 }, children: nodes }],
  };
}

function buildSettingsBody(state, accounts, prefs, lang, isTv) {
  const nodes = [];
  const tvNotice = buildTvNotice(lang, isTv);
  if (tvNotice) nodes.push(tvNotice);

  const webAvailable =
    typeof kino !== "undefined" && kino.visualBrowser && kino.visualBrowser.available === true;
  if (!webAvailable && !isTv) {
    nodes.push({
      type: "banner",
      role: "warning",
      title: "",
      text: tr(
        lang,
        "En este aparato la ventana web no está disponible. Puedes conectar desde tu celular o usar Opciones avanzadas.",
        "The web window is unavailable on this device. You can connect from your phone or use Advanced options."
      ),
      dismissible: false,
    });
  }

  if (state.errorText) {
    nodes.push({ type: "banner", role: "warning", title: "", text: state.errorText, dismissible: false });
  }

  for (let i = 0; i < SITE_ORDER.length; i++) {
    const siteId = SITE_ORDER[i];
    const site = SITES[siteId];
    const siteAccounts = accounts.filter((a) => normalizeSiteId(a.siteId) === siteId);
    const activeId = prefs.activeAccountBySite[siteId] || (siteAccounts[0] && siteAccounts[0].id);

    const cardChildren = [
      {
        type: "listTile",
        title: site.name,
        subtitle: tr(lang, site.subtitleEs, site.subtitleEn),
        leading: { type: "icon", name: "bookmark", style: { color: "primary" } },
      },
      {
        type: "row",
        wrap: true,
        style: { gap: 8 },
        children: [
          {
            type: "button",
            label: tr(lang, "Conectar cuenta", "Connect account"),
            variant: "primary",
            onTap: { event: "connect_account", arg: siteId },
          },
        ],
      },
    ];

    for (let j = 0; j < siteAccounts.length; j++) {
      const acc = siteAccounts[j];
      const isCurrent = acc.id === activeId;
      const actionButtons = [];
      if (acc.status === "needs_verification") {
        actionButtons.push({
          type: "button",
          label: tr(lang, "Verificar", "Verify"),
          variant: "primary",
          onTap: { event: "verify_account", arg: acc.id },
        });
      } else if (acc.status === "needs_login") {
        actionButtons.push({
          type: "button",
          label: tr(lang, "Iniciar sesión", "Sign in"),
          variant: "primary",
          onTap: { event: "relogin_account", arg: acc.id },
        });
      } else if (acc.status === "site_error") {
        actionButtons.push({
          type: "button",
          label: tr(lang, "Reintentar", "Retry"),
          variant: "secondary",
          onTap: { event: "revalidate_account", arg: acc.id },
        });
      } else if (!isCurrent) {
        actionButtons.push({
          type: "button",
          label: tr(lang, "Usar cuenta", "Use account"),
          variant: "secondary",
          onTap: { event: "select_account", arg: siteId + "|" + acc.id },
        });
      }
      actionButtons.push({
        type: "button",
        label: tr(lang, "Eliminar", "Delete"),
        variant: "text",
        onTap: { event: "ask_delete", arg: acc.id },
      });

      const shownName =
        acc.displayName && acc.displayName !== site.name
          ? acc.displayName
          : tr(lang, "Cuenta " + (j + 1), "Account " + (j + 1));

      cardChildren.push({
        type: "listTile",
        title: shownName + (isCurrent ? " ✓" : ""),
        subtitle: statusLabel(acc.status, lang),
        leading: { type: "icon", name: "person" },
      });
      cardChildren.push({
        type: "row",
        wrap: true,
        style: { gap: 8 },
        children: actionButtons,
      });
    }

    nodes.push({
      type: "card",
      variant: "plain",
      canRequestFocus: true,
      style: { gap: 8 },
      children: cardChildren,
    });
  }

  nodes.push({
    type: "row",
    wrap: true,
    style: { gap: 8 },
    children: [
      {
        type: "button",
        label: tr(lang, "Opciones avanzadas (respaldo manual)", "Advanced options (manual fallback)"),
        variant: "text",
        onTap: { event: "toggle_advanced" },
      },
      {
        type: "button",
        label: tr(lang, "Diagnóstico", "Diagnostics"),
        variant: "text",
        onTap: { event: "open_diag" },
      },
    ],
  });

  if (state.showAdvanced) {
    nodes.push({
      type: "card",
      variant: "plain",
      style: { gap: 10 },
      children: [
        {
          type: "text",
          text: tr(
            lang,
            "Respaldo manual para aparatos sin WebView. El campo se oculta como secreto y nunca se muestra ni se registra.",
            "Manual fallback for devices without WebView. This field is masked as a secret and never echoed or logged."
          ),
          variant: "caption",
        },
        {
          type: "textInput",
          key: "manual_label",
          label: tr(lang, "Nombre de la cuenta", "Account label"),
          hint: tr(lang, "Ej. Lectura principal", "E.g. Main reader"),
        },
        {
          type: "textInput",
          key: "manual_cookie",
          label: tr(lang, "Encabezado Cookie del sitio", "Site Cookie header"),
          hint: tr(lang, "Encabezado Cookie del sitio", "Site Cookie header"),
          secret: true,
        },
        {
          type: "button",
          label: tr(lang, "Validar y guardar", "Validate and save"),
          variant: "primary",
          onTap: { event: "save_manual_cookie" },
        },
      ],
    });
  }

  return {
    type: "scroll",
    horizontal: false,
    children: [{ type: "col", style: { gap: 12 }, children: nodes }],
  };
}

// ---------------------------------------------------------------------------
// Pantalla principal (`screen`)
// ---------------------------------------------------------------------------
export async function screen(ctx) {
  const lang = resolveLang(ctx);
  const isTv = isTvDevice(ctx);
  const prefs = await getPrefs();
  const state = normalizeState(ctx && ctx.state, prefs.activeSiteId);
  const accounts = await getAccountsIndex();
  const site = siteOf(state.activeSiteId);
  const activeAccount = getActiveAccount(accounts, prefs, state.activeSiteId);

  if (runtime.siteId !== state.activeSiteId) {
    clearSiteRuntimeCache(state.activeSiteId);
  }

  let title = tr(lang, "Cuentas de Manga", "Manga Accounts");
  let leading = {
    type: "button",
    variant: "icon",
    icon: "close",
    label: tr(lang, "Cerrar", "Close"),
    onTap: { go: { close: true } },
  };
  let actions = [];
  let body;

  if (state.route === "reader") {
    title = state.selectedChapter
      ? tr(lang, "Cap. ", "Ch. ") + state.selectedChapter.name
      : tr(lang, "Lector", "Reader");
    leading = {
      type: "button",
      variant: "icon",
      icon: "arrow_back",
      label: tr(lang, "Volver", "Back"),
      onTap: { event: "nav_back" },
    };
    body = buildReaderBody(state, lang);
  } else if (state.route === "series") {
    title = (state.selectedSeries && state.selectedSeries.title) || site.name;
    leading = {
      type: "button",
      variant: "icon",
      icon: "arrow_back",
      label: tr(lang, "Volver", "Back"),
      onTap: { event: "nav_back" },
    };
    actions = [
      {
        type: "button",
        variant: "icon",
        icon: "refresh",
        label: tr(lang, "Actualizar", "Refresh"),
        onTap: { event: "refresh_current" },
      },
    ];
    body = buildSeriesBody(state, activeAccount, lang);
  } else {
    actions = [
      {
        type: "button",
        variant: "icon",
        icon: "tune",
        label: tr(lang, "Cambiar sitio", "Switch site"),
        onTap: { event: "open_site_switcher" },
      },
      {
        type: "button",
        variant: "icon",
        icon: "refresh",
        label: tr(lang, "Actualizar", "Refresh"),
        onTap: { event: "refresh_current" },
      },
    ];

    if (state.tab === "home") {
      title = tr(lang, "Inicio", "Home");
      body = buildHomeBody(state, site, activeAccount, lang, isTv);
    } else if (state.tab === "site") {
      title = site.name;
      body = buildSiteBody(state, site, activeAccount, lang, isTv);
    } else {
      title = tr(lang, "Configuración", "Settings");
      body = buildSettingsBody(state, accounts, prefs, lang, isTv);
    }
  }

  return {
    type: "scaffold",
    appBar: {
      type: "appBar",
      title,
      leading,
      actions,
      mergeWithKinoBar: true,
      dense: true,
    },
    body,
    bottomNavigationBar: {
      type: "navigationBar",
      value: state.tab,
      items: [
        { key: "home", icon: "home", label: tr(lang, "Inicio", "Home") },
        { key: "site", icon: "bookmark", label: site.shortName },
        { key: "settings", icon: "settings", label: tr(lang, "Ajustes", "Settings") },
      ],
      onChange: "nav_tab",
    },
  };
}

// ---------------------------------------------------------------------------
// Conexión segura con la ventana web real de Kino (visualBrowser)
// ---------------------------------------------------------------------------
async function connectViaVisualBrowser(siteId, existingAccountId, mode, lang) {
  const site = siteOf(siteId);
  const now = new Date().toISOString();
  if (!kino.visualBrowser || typeof kino.visualBrowser.open !== "function") {
    await saveDiag({ at: now, windowStatus: "unavailable", cookieNames: [], finalHost: "—", authStatus: "skipped", appStatus: "skipped", sso: "skipped" });
    return {
      ok: false,
      error: tr(lang, "La ventana web no está disponible en este aparato.", "Web window is unavailable on this device."),
    };
  }
  if (kino.visualBrowser.available === false) {
    await saveDiag({ at: now, windowStatus: "unavailable_webview", cookieNames: [], finalHost: "—", authStatus: "skipped", appStatus: "skipped", sso: "skipped" });
    return {
      ok: false,
      error: tr(
        lang,
        "Este aparato no tiene WebView para abrir la ventana web. Usa Opciones avanzadas.",
        "This device cannot open the web window. Use Advanced options."
      ),
    };
  }

  let result;
  try {
    // IMPORTANTE: NO usar doneWhen:{cookies:["nuxt-session"]} porque olympusxyz.com
    // emite nuxt-session incluso antes de iniciar sesión (cerraría la ventana al instante).
    result = await kino.visualBrowser.open({
      url: site.loginUrl,
      title: site.name,
      userAgent: "browser",
      collect: {
        cookies: OLYMPUS_COOKIE_NAMES,
        cookiePaths: ["/", "/api"],
        finalUrl: true,
      },
      timeoutMs: 300000,
    });
  } catch (err) {
    const code = (err && err.code) || "open_error";
    await saveDiag({ at: now, windowStatus: code, cookieNames: [], finalHost: "—", authStatus: "skipped", appStatus: "skipped", sso: "skipped" });
    if (code === "unavailable") {
      return {
        ok: false,
        error: tr(lang, "La ventana web no está disponible en este aparato. Usa Opciones avanzadas.", "Web window is unavailable on this device. Use Advanced options."),
      };
    }
    if (code === "busy") {
      return {
        ok: false,
        error: tr(lang, "Ya hay una ventana web abierta.", "A web window is already open."),
      };
    }
    return {
      ok: false,
      error: tr(lang, "No se pudo abrir la ventana web. Intenta de nuevo o usa Opciones avanzadas.", "Could not open the web window. Try again or use Advanced options."),
    };
  }

  const finalHost = result && result.finalUrl ? hostOfUrl(result.finalUrl) || "—" : "—";

  if (!result || result.status === "closed" || result.status === "cancelled") {
    await saveDiag({
      at: now,
      windowStatus: (result && result.status) || "closed",
      cookieNames: [],
      finalHost,
      authStatus: "skipped",
      appStatus: "skipped",
      sso: "skipped",
      note: tr(lang, "Para guardar cookies debes tocar Listo en la barra superior.", "Tap Done in the top bar to save cookies."),
    });
    return {
      ok: false,
      error: tr(
        lang,
        "Ventana cerrada sin confirmar. Inicia sesión y toca Listo en la barra superior para guardar tu cuenta.",
        "Window closed before confirming. Sign in and tap Done in the top bar to save your account."
      ),
    };
  }
  if (result.status === "timeout") {
    await saveDiag({ at: now, windowStatus: "timeout", cookieNames: [], finalHost, authStatus: "skipped", appStatus: "skipped", sso: "skipped" });
    return {
      ok: false,
      error: tr(lang, "Se agotó el tiempo en la ventana web. Intenta de nuevo.", "The web window timed out. Please try again."),
    };
  }
  if (result.status !== "done") {
    await saveDiag({ at: now, windowStatus: String(result.status), cookieNames: [], finalHost, authStatus: "skipped", appStatus: "skipped", sso: "skipped" });
    return {
      ok: false,
      error: tr(lang, "No se completó el inicio de sesión.", "Sign in was not completed."),
    };
  }

  const cookieNames =
    result.cookies && typeof result.cookies === "object" && !Array.isArray(result.cookies)
      ? Object.keys(result.cookies).filter((k) => Boolean(result.cookies[k]))
      : Array.isArray(result.cookies)
        ? result.cookies.map((c) => c && c.name).filter(Boolean)
        : [];

  if (cookieNames.length === 0) {
    await saveDiag({
      at: now,
      windowStatus: "done",
      cookieNames: [],
      finalHost,
      authStatus: "skipped",
      appStatus: "skipped",
      sso: "skipped",
      note: tr(lang, "Kino no recibió cookies de sesión de la ventana.", "Kino did not receive session cookies from the window."),
    });
    return {
      ok: false,
      error: tr(
        lang,
        "No se recibieron cookies de sesión al cerrar. Toca Diagnóstico para ver el detalle o usa Opciones avanzadas.",
        "No session cookies were received. Tap Diagnostics for details or use Advanced options."
      ),
    };
  }

  const prevSession = existingAccountId ? await getAccountSession(existingAccountId) : null;
  const jar = prevSession && mode === "verify" ? Object.assign({}, prevSession.cookiesByHost) : {};
  applyCollectedCookies(jar, site, result.cookies);

  const check = await validateSession(site.id, jar);
  let ssoStatus = "skipped";
  let appStatus = check.appStatus || "—";

  if (check.ok) {
    ssoStatus = await syncSso(site, jar);
    if (appStatus === "pending") {
      const appCheck = await probeUserHost(site.appHost, jar);
      appStatus = appCheck.httpLabel;
    }
  }

  await saveDiag({
    at: now,
    windowStatus: "done",
    cookieNames,
    finalHost,
    authStatus: check.authStatus || "—",
    appStatus,
    sso: ssoStatus,
    note: check.ok ? tr(lang, "Sesión verificada.", "Session verified.") : "",
  });

  const accounts = await getAccountsIndex();
  let targetId = existingAccountId;

  // Si es una cuenta nueva y NO quedó autenticada, NO creamos una tarjeta duplicada.
  if (!targetId && !check.ok) {
    return {
      ok: false,
      error: tr(
        lang,
        "La sesión no quedó activa (" + check.authStatus + " · cookies: " + cookieNames.join(", ") + "). Inicia sesión antes de tocar Listo o abre Diagnóstico.",
        "Session was not active (" + check.authStatus + " · cookies: " + cookieNames.join(", ") + "). Sign in before tapping Done or open Diagnostics."
      ),
    };
  }

  // Deduplicar si ya existe una cuenta con el mismo id remoto o nombre visible.
  if (!targetId && check.ok) {
    const dup = accounts.find(
      (a) =>
        normalizeSiteId(a.siteId) === site.id &&
        ((check.remoteUserId && a.remoteUserId && a.remoteUserId === check.remoteUserId) ||
          (check.displayName && a.displayName === check.displayName))
    );
    if (dup) targetId = dup.id;
  }

  if (targetId) {
    const idx = accounts.findIndex((a) => a.id === targetId);
    if (idx >= 0) {
      accounts[idx].siteId = site.id;
      accounts[idx].status = check.status;
      accounts[idx].lastErrorCode = check.errorCode;
      accounts[idx].lastValidatedAt = now;
      if (check.displayName) accounts[idx].displayName = check.displayName;
      if (check.remoteUserId) accounts[idx].remoteUserId = check.remoteUserId;
    }
  } else {
    targetId = safeId("acc");
    accounts.push({
      id: targetId,
      siteId: site.id,
      remoteUserId: check.remoteUserId || null,
      displayName: check.displayName || tr(lang, "Cuenta " + (accounts.length + 1), "Account " + (accounts.length + 1)),
      status: check.status,
      lastValidatedAt: now,
      lastErrorCode: check.errorCode,
    });
  }

  await saveAccountsIndex(accounts);
  await saveAccountSession(targetId, { cookiesByHost: jar, updatedAt: now });

  const prefs = await getPrefs();
  prefs.activeAccountBySite[site.id] = targetId;
  await savePrefs(prefs);

  runtime.bookmarksLoaded = false;
  runtime.likesLoaded = false;
  runtime.historyLoaded = false;
  runtime.seriesDetailKey = "";

  return {
    ok: check.ok,
    error: check.ok ? null : statusLabel(check.status, lang) + " (" + check.authStatus + ")",
  };
}

// ---------------------------------------------------------------------------
// Eventos de pantalla (`screenEvent`)
// ---------------------------------------------------------------------------
export async function screenEvent(event, ctx) {
  // IMPORTANTE: Kino real llama `screenEvent(event)` con UN SOLO argumento:
  // `{ name, arg?, value?, state, route, device, lang, ... }`.
  const ev = event && typeof event === "object" ? event : {};
  const mergedCtx = ctx && typeof ctx === "object" ? ctx : ev;
  const lang = resolveLang(mergedCtx);
  const prefs = await getPrefs();
  const rawState = ev.state !== undefined ? ev.state : ctx && ctx.state;
  const state = normalizeState(rawState, prefs.activeSiteId);
  const name = ev.name ? String(ev.name) : "open";
  const argObj = parseArg(ev.arg, ev.args);
  const argValue =
    ev.value !== undefined && typeof ev.value !== "object"
      ? String(ev.value)
      : argObj.value !== undefined
        ? String(argObj.value)
        : "";
  const inputs =
    ev.inputs ||
    (ctx && ctx.inputs) ||
    (ev.value && typeof ev.value === "object" ? ev.value : {});

  let dialog = null;
  let sheet = null;
  let toast = null;
  state.errorText = null;

  if (name === "noop") {
    return { state };
  }

  if (name === "open_site_switcher") {
    return { state, dialog: buildSiteSwitcherDialog(state.activeSiteId, lang) };
  }

  if (name === "switch_site") {
    const nextSiteId = normalizeSiteId(argValue || argObj.siteId || state.activeSiteId);
    clearSiteRuntimeCache(nextSiteId);
    prefs.activeSiteId = nextSiteId;
    await savePrefs(prefs);

    const freshState = makeDefaultState(nextSiteId);
    freshState.tab = "site";
    freshState.siteTab = "catalog";

    const accounts = await getAccountsIndex();
    const activeAccount = getActiveAccount(accounts, prefs, nextSiteId);
    await ensureActiveDataLoaded(freshState, activeAccount, lang);

    return {
      state: freshState,
      toast: tr(lang, "Vista actualizada: " + siteOf(nextSiteId).name, "View refreshed: " + siteOf(nextSiteId).name),
    };
  }

  if (name === "nav_tab") {
    state.tab = argValue === "site" || argValue === "settings" ? argValue : "home";
    state.route = "tabs";
  } else if (name === "open_bookmarks_tab") {
    state.tab = "site";
    state.siteTab = "bookmarks";
    state.route = "tabs";
  } else if (name === "change_site_tab") {
    state.siteTab =
      argValue === "bookmarks" || argValue === "likes" || argValue === "history"
        ? argValue
        : "catalog";
    state.route = "tabs";
  } else if (name === "nav_back") {
    if (state.route === "reader") state.route = "series";
    else state.route = "tabs";
  } else if (name === "refresh_current") {
    if (state.route === "series") {
      runtime.seriesDetailKey = "";
      runtime.seriesDetailCacheKey = "";
    } else if (state.route === "reader") {
      runtime.chapterPagesKey = "";
    } else if (state.tab === "home") {
      runtime.homeLoaded = false;
    } else if (state.siteTab === "catalog") {
      runtime.catalogLoaded = false;
    } else if (state.siteTab === "bookmarks") {
      runtime.bookmarksLoaded = false;
    } else if (state.siteTab === "likes") {
      runtime.likesLoaded = false;
    } else if (state.siteTab === "history") {
      runtime.historyLoaded = false;
    }
  } else if (name === "load_more_home") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    const sess = acc ? await getAccountSession(acc.id) : null;
    const res = await fetchNewChapters(state.activeSiteId, runtime.homePage + 1, sess ? sess.cookiesByHost : null);
    const merged = dedupeByKey(runtime.newChapters, res.items, (it) => it.type + ":" + it.slug);
    runtime.homeHasMore = res.hasMore && merged.length > runtime.newChapters.length;
    runtime.newChapters = merged;
    runtime.homePage = res.page;
    return { state };
  } else if (name === "load_more_catalog") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    const sess = acc ? await getAccountSession(acc.id) : null;
    const cat = await fetchCatalog(
      state.activeSiteId,
      {
        type: state.catalogType,
        page: runtime.catalogPage + 1,
        direction: state.catalogDir,
        genreId: state.selectedGenreId,
        query: state.searchQuery,
      },
      sess ? sess.cookiesByHost : null
    );
    const merged = dedupeByKey(runtime.catalogItems, cat.items, (it) => it.type + ":" + it.slug);
    runtime.catalogItems = merged;
    runtime.catalogPage = cat.page;
    runtime.catalogLastPage = cat.lastPage;
    runtime.catalogHasMore = cat.hasMore && cat.items.length > 0;
    return { state };
  } else if (name === "load_more_bookmarks") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (acc && acc.status === "connected") {
      const res = await fetchBookmarksForAccount(state.activeSiteId, acc, runtime.bookmarksPage + 1);
      const merged = dedupeByKey(runtime.bookmarks, res.items, (it) => it.type + ":" + it.slug);
      runtime.bookmarksHasMore = res.hasMore && merged.length > runtime.bookmarks.length;
      runtime.bookmarks = merged;
      runtime.bookmarksPage = res.page;
    }
    return { state };
  } else if (name === "load_more_likes") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (acc && acc.status === "connected") {
      const res = await fetchLikesForAccount(state.activeSiteId, acc, runtime.likesPage + 1);
      const merged = dedupeByKey(runtime.likes, res.items, (it) => it.type + ":" + it.slug);
      runtime.likesHasMore = res.hasMore && merged.length > runtime.likes.length;
      runtime.likes = merged;
      runtime.likesPage = res.page;
    }
    return { state };
  } else if (name === "load_more_history") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (acc && acc.status === "connected") {
      const res = await fetchHistoryForAccount(state.activeSiteId, acc, "all", runtime.historyPage + 1);
      const merged = dedupeByKey(
        runtime.history,
        res.items,
        (it) => it.type + ":" + String(it.chapterId || it.chapterName) + ":" + it.seriesSlug
      );
      runtime.historyHasMore = res.hasMore && merged.length > runtime.history.length;
      runtime.history = merged;
      runtime.historyPage = res.page;
    }
    return { state };
  } else if (name === "load_more_chapters") {
    if (state.selectedSeries) {
      const accounts = await getAccountsIndex();
      const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
      const sess = acc ? await getAccountSession(acc.id) : null;
      const chData = await fetchSeriesChaptersPage(
        state.activeSiteId,
        state.selectedSeries,
        runtime.chaptersPage + 1,
        state.chaptersDir,
        sess ? sess.cookiesByHost : null
      );
      const merged = dedupeByKey(runtime.chapters, chData.chapters, (c) => String(c.id || c.name));
      runtime.chapters = merged;
      runtime.chaptersPage = chData.page;
      runtime.chaptersLastPage = chData.lastPage;
      runtime.chaptersHasMore = chData.hasMore && chData.chapters.length > 0;
    }
    return { state };
  } else if (name === "submit_search") {
    const rawQ = inputs.search_q !== undefined ? String(inputs.search_q) : argValue;
    state.searchQuery = rawQ.trim().slice(0, 120);
    runtime.catalogLoaded = false;
  } else if (name === "set_catalog_type") {
    state.catalogType = normalizeType(argValue);
    runtime.catalogLoaded = false;
  } else if (name === "open_genres_sheet") {
    if (!runtime.genresLoaded) {
      runtime.genres = await fetchGenres(state.activeSiteId);
      runtime.genresLoaded = true;
    }
    sheet = buildGenresSheet(state.selectedGenreId, lang);
  } else if (name === "pick_genre") {
    state.selectedGenreId = argValue ? Number(argValue) : null;
    runtime.catalogLoaded = false;
  } else if (name === "clear_filters") {
    state.searchQuery = "";
    state.selectedGenreId = null;
    runtime.catalogLoaded = false;
  } else if (name === "open_series") {
    const item = resolveIndexedItem(argValue);
    if (item) {
      state.selectedSeries = {
        id: Number(item.id) || 0,
        slug: cleanSlug(item.slug),
        title: String(item.title || item.slug),
        type: normalizeType(item.type),
        coverUrl: item.coverUrl || "",
      };
      state.route = "series";
      runtime.seriesDetailKey = "";
    }
  } else if (name === "toggle_chapters_dir") {
    state.chaptersDir = state.chaptersDir === "desc" ? "asc" : "desc";
    runtime.seriesDetailKey = "";
  } else if (name === "open_chapter") {
    const parts = argValue.split("|");
    const chapter = { id: Number(parts[0]) || 0, name: parts[1] || String(parts[0]) };
    state.selectedChapter = chapter;
    // No navegar a la vista intermedia ni descargar HTML del capítulo:
    // abrir directamente el mensaje para lanzarlo en la ventana web.
    const accounts = await getAccountsIndex();
    const activeAccount = getActiveAccount(accounts, prefs, state.activeSiteId);
    return {
      state,
      dialog: buildChapterOpenDialog(state.selectedSeries, chapter, activeAccount, lang),
    };
  } else if (name === "reader_step") {
    const ch = state.selectedChapter;
    if (ch && runtime.chapters.length > 0) {
      const idx = runtime.chapters.findIndex((c) => c.id === ch.id || c.name === ch.name);
      const nextIdx = argValue === "next" ? idx - 1 : idx + 1;
      if (nextIdx >= 0 && nextIdx < runtime.chapters.length) {
        const target = runtime.chapters[nextIdx];
        state.selectedChapter = { id: target.id, name: target.name };
        runtime.chapterPagesKey = "";
      }
    }
  } else if (name === "open_chapter_browser") {
    const site = siteOf(state.activeSiteId);
    const s = state.selectedSeries;
    let ch = state.selectedChapter;
    if (argValue && argValue.includes("|")) {
      const parts = argValue.split("|");
      ch = { id: Number(parts[0]) || 0, name: parts[1] || String(parts[0]) };
      state.selectedChapter = ch;
    }
    if (s && ch && kino.visualBrowser && typeof kino.visualBrowser.open === "function") {
      try {
        const chUrl =
          "https://" +
          site.appHost +
          "/series/" +
          encodeURIComponent(seriesPathSlug(s.type, s.slug)) +
          "/capitulo/" +
          encodeURIComponent(String(ch.name || ch.id));
        await kino.visualBrowser.open({
          url: chUrl,
          title: String(s.title + " · " + ch.name).slice(0, 60),
          userAgent: "browser",
          timeoutMs: 600000,
        });
      } catch {
        state.errorText = tr(
          lang,
          "No se pudo abrir la ventana web en este aparato.",
          "Could not open the web window on this device."
        );
      }
    }
    return { state };
  } else if (name === "toggle_series_bookmark") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (!acc || acc.status !== "connected") {
      toast = tr(lang, "Conecta tu cuenta en Ajustes primero.", "Connect your account in Settings first.");
    } else if (state.selectedSeries) {
      const next = !runtime.seriesStatus.bookmarked;
      try {
        const ok = await postBookmark(state.activeSiteId, acc, state.selectedSeries.id, next, state.selectedSeries.type);
        if (ok) {
          runtime.seriesStatus.bookmarked = next;
          runtime.bookmarksLoaded = false;
          toast = next
            ? tr(lang, "Guardado en favoritos.", "Saved to bookmarks.")
            : tr(lang, "Quitado de favoritos.", "Removed from bookmarks.");
        }
      } catch {
        toast = tr(lang, "No se pudo actualizar favoritos.", "Could not update bookmarks.");
      }
    }
    return { state, toast };
  } else if (name === "toggle_series_like") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (!acc || acc.status !== "connected") {
      toast = tr(lang, "Conecta tu cuenta en Ajustes primero.", "Connect your account in Settings first.");
    } else if (state.selectedSeries) {
      const next = !runtime.seriesStatus.liked;
      try {
        const ok = await postLike(state.activeSiteId, acc, state.selectedSeries.id, next, state.selectedSeries.type);
        if (ok) {
          runtime.seriesStatus.liked = next;
          await upsertStoredLike(state.activeSiteId, acc.id, runtime.seriesDetail || state.selectedSeries, next);
          runtime.likesLoaded = false;
          toast = next
            ? tr(lang, "Agregado a Me gusta.", "Added to Likes.")
            : tr(lang, "Quitado de Me gusta.", "Removed from Likes.");
        }
      } catch {
        toast = tr(lang, "No se pudo actualizar Me gusta.", "Could not update Like.");
      }
    }
    return { state, toast };
  } else if (name === "mark_current_chapter_read" || name === "mark_history_read") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (!acc || acc.status !== "connected") {
      toast = tr(lang, "Conecta tu cuenta en Ajustes primero.", "Connect your account in Settings first.");
    } else {
      let chId = state.selectedChapter ? state.selectedChapter.id : 0;
      let type = state.selectedSeries ? state.selectedSeries.type : "comic";
      if (name === "mark_history_read") {
        const parts = argValue.split("|");
        chId = Number(parts[0]) || 0;
        type = normalizeType(parts[1]);
      }
      if (chId > 0) {
        const ok = await postChapterRead(state.activeSiteId, acc, chId, type);
        if (ok) {
          runtime.historyLoaded = false;
          const match = runtime.chapters.find((c) => c.id === chId);
          if (match) match.readByAuth = true;
          const s = runtime.seriesDetail || state.selectedSeries;
          if (s && s.slug) {
            const nowIso = new Date().toISOString();
            const chName = (match && match.name) || (state.selectedChapter && state.selectedChapter.name) || String(chId);
            runtime.history = dedupeByKey(
              [
                {
                  chapterId: chId,
                  seriesId: Number(s.id) || 0,
                  slug: cleanSlug(s.slug),
                  seriesSlug: cleanSlug(s.slug),
                  title: String(s.title || s.slug),
                  seriesTitle: String(s.title || s.slug),
                  chapterName: String(chName),
                  type: normalizeType(type),
                  coverUrl: s.coverUrl || "",
                  readAt: shortDate(nowIso),
                  sortKey: nowIso,
                },
              ],
              runtime.history,
              (it) => it.type + ":" + String(it.chapterId || it.chapterName) + ":" + it.seriesSlug
            );
          }
          toast = tr(lang, "Capítulo marcado como leído.", "Chapter marked as read.");
        }
      }
    }
    return { state, toast };
  } else if (name === "connect_account") {
    const res = await connectViaVisualBrowser(state.activeSiteId, null, "connect", lang);
    if (res.error) state.errorText = res.error;
    else if (res.ok) toast = tr(lang, "Cuenta conectada.", "Account connected.");
    return { state, toast };
  } else if (name === "verify_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) {
      const res = await connectViaVisualBrowser(acc.siteId, acc.id, "verify", lang);
      if (res.error) state.errorText = res.error;
      else if (res.ok) toast = tr(lang, "Verificación completada.", "Verification complete.");
    }
    return { state, toast };
  } else if (name === "relogin_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) {
      const res = await connectViaVisualBrowser(acc.siteId, acc.id, "connect", lang);
      if (res.error) state.errorText = res.error;
      else if (res.ok) toast = tr(lang, "Sesión renovada.", "Session renewed.");
    }
    return { state, toast };
  } else if (name === "revalidate_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const idx = accounts.findIndex((a) => a.id === targetId);
    if (idx >= 0) {
      const sess = await getAccountSession(targetId);
      const check = await validateSession(accounts[idx].siteId, (sess && sess.cookiesByHost) || {});
      accounts[idx].status = check.status;
      accounts[idx].lastErrorCode = check.errorCode;
      accounts[idx].lastValidatedAt = new Date().toISOString();
      if (check.displayName) accounts[idx].displayName = check.displayName;
      await saveAccountsIndex(accounts);
      toast = statusLabel(check.status, lang);
    }
    return { state, toast };
  } else if (name === "select_account") {
    const parts = argValue.split("|");
    const siteId = normalizeSiteId(parts[0]);
    const accId = parts[1];
    if (accId) {
      prefs.activeAccountBySite[siteId] = accId;
      await savePrefs(prefs);
      runtime.bookmarksLoaded = false;
      runtime.likesLoaded = false;
      runtime.historyLoaded = false;
      runtime.seriesDetailKey = "";
      toast = tr(lang, "Cuenta activa actualizada.", "Active account updated.");
    }
    return { state, toast };
  } else if (name === "ask_delete") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) dialog = buildDeleteConfirmDialog(acc, lang);
  } else if (name === "do_delete") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const target = accounts.find((a) => a.id === targetId);
    await saveAccountsIndex(accounts.filter((a) => a.id !== targetId));
    await removeAccountSession(targetId);
    await removeStoredLikes(target ? target.siteId : state.activeSiteId, targetId);
    runtime.bookmarksLoaded = false;
    runtime.likesLoaded = false;
    runtime.historyLoaded = false;
    toast = tr(lang, "Cuenta eliminada.", "Account deleted.");
    return { state, toast };
  } else if (name === "toggle_advanced") {
    state.showAdvanced = !state.showAdvanced;
    return { state };
  } else if (name === "open_diag") {
    const diag = await getDiag();
    return { state, dialog: buildDiagDialog(diag, lang) };
  } else if (name === "save_manual_cookie") {
    const rawCookie = String(inputs.manual_cookie || "").trim();
    const label = String(inputs.manual_label || "").trim().slice(0, 60);
    if (!rawCookie) {
      state.errorText = tr(lang, "Pega el encabezado Cookie antes de guardar.", "Paste the Cookie header before saving.");
    } else {
      const site = siteOf(state.activeSiteId);
      const jar = {};
      const parsed = parseCookieHeaderString(rawCookie);
      applyCookiesToJar(jar, site.authHost, parsed);
      applyCookiesToJar(jar, site.appHost, parsed);
      const check = await validateSession(state.activeSiteId, jar);
      let ssoStatus = "skipped";
      if (check.ok) ssoStatus = await syncSso(site, jar);
      const now = new Date().toISOString();
      await saveDiag({
        at: now,
        windowStatus: "manual",
        cookieNames: parsed.map((c) => c.name),
        finalHost: site.authHost,
        authStatus: check.authStatus || "—",
        appStatus: check.appStatus || "—",
        sso: ssoStatus,
      });
      if (!check.ok) {
        state.errorText = tr(
          lang,
          "Las cookies pegadas no iniciaron sesión (" + check.authStatus + "). Revisa que incluyan nuxt-session vigente.",
          "Pasted cookies did not sign in (" + check.authStatus + "). Check that they include an active nuxt-session."
        );
      } else {
        const accounts = await getAccountsIndex();
        const dup = accounts.find(
          (a) =>
            normalizeSiteId(a.siteId) === site.id &&
            ((check.remoteUserId && a.remoteUserId && a.remoteUserId === check.remoteUserId) ||
              (check.displayName && a.displayName === check.displayName))
        );
        const id = dup ? dup.id : safeId("acc");
        if (dup) {
          dup.displayName = label || check.displayName || dup.displayName;
          dup.remoteUserId = check.remoteUserId || dup.remoteUserId || null;
          dup.status = check.status;
          dup.lastValidatedAt = now;
          dup.lastErrorCode = null;
        } else {
          accounts.push({
            id,
            siteId: site.id,
            remoteUserId: check.remoteUserId || null,
            displayName: label || check.displayName || tr(lang, "Cuenta " + (accounts.length + 1), "Account " + (accounts.length + 1)),
            status: check.status,
            lastValidatedAt: now,
            lastErrorCode: check.errorCode,
          });
        }
        await saveAccountsIndex(accounts);
        await saveAccountSession(id, { cookiesByHost: jar, updatedAt: now });
        prefs.activeAccountBySite[site.id] = id;
        await savePrefs(prefs);
        state.showAdvanced = false;
        toast = tr(lang, "Cuenta validada y guardada.", "Account validated and saved.");
      }
    }
    return { state, toast };
  }

  const accounts = await getAccountsIndex();
  const activeAccount = getActiveAccount(accounts, prefs, state.activeSiteId);
  if (!dialog && !sheet) {
    await ensureActiveDataLoaded(state, activeAccount, lang);
  }

  const answer = { state };
  if (dialog) answer.dialog = dialog;
  if (sheet) answer.sheet = sheet;
  if (toast) answer.toast = toast;
  return answer;
}
