// Cuentas de Manga — Plugin de Kino (QuickJS ES Module)
// Sin globals de Node ni navegador: usa únicamente kino.fetch, kino.sleep,
// kino.storage, kino.visualBrowser, kino.lang y kino.error.

const STORAGE_INDEX_KEY = "accounts_index_v1";
const STORAGE_SESSION_PREFIX = "session_v1:";
const STORAGE_PREFS_KEY = "prefs_v1";
const RATE_LIMIT_MS = 280;
const MAX_GET_RETRIES = 2;
const DEFAULT_SITE_ID = "olympusscan";

// Registro de sitios: agregar un nuevo sitio aquí lo muestra automáticamente
// en el modal "Cambiar sitio" y aísla sus datos y cookies.
const SITES = {
  olympusscan: {
    id: "olympusscan",
    name: "OlympusScan",
    shortName: "Olympus",
    authHost: "olympusxyz.com",
    appHost: "zonaolympus.unlimitedcalculators.com",
    subtitleEs: "olympusxyz.com · Catálogo, capítulos y cuentas",
    subtitleEn: "olympusxyz.com · Catalog, chapters and accounts",
  },
  zonaolympus: {
    id: "zonaolympus",
    name: "ZonaOlympus",
    shortName: "Zona",
    authHost: "zonaolympus.unlimitedcalculators.com",
    appHost: "zonaolympus.unlimitedcalculators.com",
    subtitleEs: "zonaolympus.unlimitedcalculators.com · Espejo directo",
    subtitleEn: "zonaolympus.unlimitedcalculators.com · Direct mirror",
  },
};

const SITE_ORDER = ["olympusscan", "zonaolympus"];

// Caché volátil en memoria por sitio activo.
// Al cambiar de sitio con switch_site se borra POR COMPLETO, sin tocar cookies.
let runtime = createEmptyRuntime(DEFAULT_SITE_ID);
let lastRequestAt = 0;

function createEmptyRuntime(siteId) {
  return {
    siteId: SITES[siteId] ? siteId : DEFAULT_SITE_ID,
    homeLoaded: false,
    newChapters: [],
    catalogLoaded: false,
    catalogKey: "",
    catalogItems: [],
    catalogPage: 1,
    catalogLastPage: 1,
    genresLoaded: false,
    genres: [],
    seriesListLoaded: false,
    seriesList: [],
    bookmarksLoaded: false,
    bookmarksAccountId: null,
    bookmarks: [],
    historyLoaded: false,
    historyAccountId: null,
    history: [],
    seriesDetailKey: "",
    seriesDetail: null,
    chapters: [],
    chaptersPage: 1,
    chaptersLastPage: 1,
    chaptersTotal: 0,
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
    .replace(/(nuxt-session|cf_clearance|session|token|password|cookie)\s*[:=]\s*[^\s;,"']+/gi, "$1=[redacted]")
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
  const s = cleanSlug(slug);
  return normalizeType(type) + "-" + s;
}

function shortDate(iso) {
  if (!iso || typeof iso !== "string") return "";
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function cleanText(raw, maxLen) {
  if (!raw || typeof raw !== "string") return "";
  const stripped = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.slice(0, maxLen || 280);
}

function indexItem(item) {
  if (!item || !item.slug) return "";
  const key = normalizeType(item.type) + ":" + (item.id || cleanSlug(item.slug)).toString().slice(0, 48);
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
  // Búsqueda directa en listas en memoria como respaldo
  const all = [].concat(runtime.catalogItems, runtime.newChapters, runtime.bookmarks, runtime.history);
  for (let i = 0; i < all.length; i++) {
    const it = all[i];
    if (!it) continue;
    const candidate = normalizeType(it.type) + ":" + (it.id || cleanSlug(it.slug)).toString().slice(0, 48);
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
  return Array.isArray(list) ? list : [];
}

async function saveAccountsIndex(list) {
  await writeJsonStorage(STORAGE_INDEX_KEY, Array.isArray(list) ? list : []);
}

async function getPrefs() {
  const prefs = await readJsonStorage(STORAGE_PREFS_KEY, {});
  const siteId = prefs && SITES[prefs.activeSiteId] ? prefs.activeSiteId : DEFAULT_SITE_ID;
  const activeAccountBySite =
    prefs && prefs.activeAccountBySite && typeof prefs.activeAccountBySite === "object"
      ? prefs.activeAccountBySite
      : {};
  return { activeSiteId: siteId, activeAccountBySite };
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
    // Si la clave no existía, ignorar.
  }
}

function getActiveAccount(accounts, prefs, siteId) {
  const siteAccounts = accounts.filter((a) => a.siteId === siteId || (siteId === "zonaolympus" && a.siteId === "olympusscan"));
  if (siteAccounts.length === 0) return null;
  const chosenId = prefs && prefs.activeAccountBySite && prefs.activeAccountBySite[siteId];
  if (chosenId) {
    const found = siteAccounts.find((a) => a.id === chosenId);
    if (found) return found;
  }
  const connected = siteAccounts.find((a) => a.status === "connected");
  return connected || siteAccounts[0];
}

// ---------------------------------------------------------------------------
// Manejo de cookies aisladas por cuenta y host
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
// Cliente HTTP con rate limiting y reintentos solo en GET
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
      accept: opts.accept || "application/json",
      "accept-language": "es-CO,es;q=0.9,en-US;q=0.7",
    },
    opts.headers || {}
  );
  if (opts.jar) {
    const cookieStr = buildCookieHeader(opts.jar, host);
    if (cookieStr) headers.cookie = cookieStr;
  }
  if (opts.body && !headers["content-type"]) {
    headers["content-type"] = "application/json";
  }

  const maxAttempts = method === "GET" ? MAX_GET_RETRIES + 1 : 1;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await waitRateLimit();
    try {
      const res = await kino.fetch(url, {
        method,
        headers,
        body: opts.body,
        redirect: opts.redirect,
      });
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
        if (typeof kino.sleep === "function") await kino.sleep(350 * (attempt + 1));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (method === "GET" && attempt < maxAttempts - 1) {
        if (typeof kino.sleep === "function") await kino.sleep(300 * (attempt + 1));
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
// Adaptador OlympusScan / ZonaOlympus
// ---------------------------------------------------------------------------
function siteOf(siteId) {
  return SITES[siteId] || SITES[DEFAULT_SITE_ID];
}

async function syncSso(site, jar) {
  if (!site || site.authHost === site.appHost) return;
  try {
    const codeUrl = "https://" + site.authHost + "/api/sso/code";
    const codeRes = await rawFetch(codeUrl, {
      method: "POST",
      jar,
      headers: { origin: "https://" + site.authHost, referer: "https://" + site.authHost + "/" },
    });
    const codeData = await readJsonSafe(codeRes);
    const code = codeData.json && (codeData.json.code || (codeData.json.data && codeData.json.data.code));
    if (!code) {
      // Fallback: algunos entornos mantienen una cookie equivalente.
      const authCookies = jar[site.authHost] || {};
      if (Object.keys(authCookies).length > 0 && !jar[site.appHost]) {
        jar[site.appHost] = Object.assign({}, authCookies);
      }
      return;
    }
    const consumeUrl =
      "https://" +
      site.appHost +
      "/api/sso/consume?code=" +
      encodeURIComponent(String(code)) +
      "&to=" +
      encodeURIComponent("/");
    await rawFetch(consumeUrl, { method: "GET", jar, accept: "text/html,application/json" });
    // Si el 302 fue opaco y no expuso set-cookie en el sandbox, mantener aislamiento por cuenta.
    if (!jar[site.appHost] || Object.keys(jar[site.appHost]).length === 0) {
      const authCookies = jar[site.authHost] || {};
      if (Object.keys(authCookies).length > 0) {
        jar[site.appHost] = Object.assign({}, authCookies);
      }
    }
  } catch {
    const authCookies = (jar && jar[site.authHost]) || {};
    if (Object.keys(authCookies).length > 0 && jar && !jar[site.appHost]) {
      jar[site.appHost] = Object.assign({}, authCookies);
    }
  }
}

async function validateSession(siteId, jar) {
  const site = siteOf(siteId);
  try {
    const res = await rawFetch("https://" + site.authHost + "/api/user", {
      method: "GET",
      jar,
      accept: "application/json",
    });
    const { text, json } = await readJsonSafe(res);
    if (res.status !== 200) {
      const failure = classifyHttpFailure(res.status, res.headers, text);
      return { ok: false, status: failure.status, errorCode: failure.errorCode, displayName: null };
    }
    const user = json && (json.data || json.user || json);
    const hasId = user && (user.id !== null && user.id !== undefined && user.id !== "");
    const isGuest = !user || user.guest === true || !hasId;
    if (isGuest) {
      return { ok: false, status: "needs_login", errorCode: "guest_session", displayName: null };
    }
    const name = String(user.username || user.name || user.display_name || "Usuario " + user.id).slice(0, 60);
    return { ok: true, status: "connected", errorCode: null, displayName: name };
  } catch {
    return { ok: false, status: "site_error", errorCode: "network_error", displayName: null };
  }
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
  const latestCh = Array.isArray(raw.last_chapters) && raw.last_chapters[0] ? String(raw.last_chapters[0].name || "") : "";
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

async function fetchNewChapters(siteId, jar) {
  const site = siteOf(siteId);
  const res = await rawFetch("https://" + site.appHost + "/api/new-chapters?page=1", {
    method: "GET",
    jar,
  });
  if (res.status !== 200) return [];
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || (Array.isArray(json) ? json : []);
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, "comic");
    if (it) out.push(it);
  }
  return out;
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
      total: filtered.length,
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
  if (res.status !== 200) {
    throw makeKinoError("unavailable", "HTTP " + res.status);
  }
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
  return {
    items,
    page: Number(bucket.current_page) || page,
    lastPage: Number(bucket.last_page) || 1,
    total: Number(bucket.total) || items.length,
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
    // Si cambia el HTML de Nuxt, mantenemos la descripción del meta tag.
  }
  return result;
}

async function fetchSeriesDetailAndChapters(siteId, series, page, direction, jar) {
  const site = siteOf(siteId);
  const slug = cleanSlug(series.slug);
  const type = normalizeType(series.type);
  const dir = direction === "asc" ? "asc" : "desc";
  const p = Math.max(1, Number(page) || 1);

  const chaptersUrl =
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

  const chRes = await rawFetch(chaptersUrl, { method: "GET", jar });
  let chapters = [];
  let lastPage = 1;
  let total = 0;
  if (chRes.status === 200) {
    const { json } = await readJsonSafe(chRes);
    const arr = (json && Array.isArray(json.data) && json.data) || [];
    chapters = arr.map((c) => ({
      id: Number(c.id) || 0,
      name: String(c.name || ""),
      publishedAt: shortDate(c.published_at || ""),
      readByAuth: Boolean(c.read_by_auth),
    }));
    if (json && json.meta) {
      lastPage = Number(json.meta.last_page) || 1;
      total = Number(json.meta.total) || chapters.length;
    } else {
      total = chapters.length;
    }
  }

  let status = { bookmarked: false, liked: false };
  try {
    const stRes = await rawFetch(
      "https://" + site.appHost + "/api/series/" + encodeURIComponent(slug) + "/status",
      { method: "GET", jar }
    );
    if (stRes.status === 200) {
      const { json } = await readJsonSafe(stRes);
      const d = (json && json.data) || json || {};
      status = { bookmarked: Boolean(d.bookmarked), liked: Boolean(d.liked) };
    }
  } catch {
    // Sin bloquear la vista de detalle.
  }

  let detail = {
    id: series.id || 0,
    slug,
    title: series.title || slug,
    type,
    coverUrl: series.coverUrl || "",
    summary: "",
    genres: [],
  };

  if (runtime.seriesDetailKey === type + ":" + slug && runtime.seriesDetail) {
    detail = runtime.seriesDetail;
  } else {
    try {
      const htmlRes = await rawFetch(
        "https://" + site.appHost + "/series/" + encodeURIComponent(seriesPathSlug(type, slug)),
        { method: "GET", jar, accept: "text/html" }
      );
      if (htmlRes.status === 200) {
        const html = await htmlRes.text();
        const extra = parseNuxtSynopsisAndGenres(html, site.appHost);
        detail.summary = extra.summary;
        detail.genres = extra.genres;
        if (!detail.coverUrl && extra.coverUrl) detail.coverUrl = extra.coverUrl;
      }
    } catch {
      // Sinopsis opcional.
    }
  }

  return { detail, chapters, page: p, lastPage, total, status };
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
          "Usa Leer en ventana web para abrir este capítulo con tu sesión.",
          "Use Read in web window to open this chapter with your session."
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
                if (typeof val !== "string") continue;
                // Descartar placeholders /cp/cp-*.jpg que OlympusScan devuelve sin JS.
                if (/\/cp\/cp-\d+\.jpg/i.test(val)) continue;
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
          "Este sitio carga las páginas del capítulo con su propio lector web. Toca Leer en ventana web para abrirlo completo con tu cuenta.",
          "This site loads chapter pages through its own web reader. Tap Read in web window to open it with your account."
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
  if (!sess) return [];
  const res = await rawFetch(
    "https://" + site.appHost + "/api/user/bookmarks?page=" + Math.max(1, Number(page) || 1),
    { method: "GET", jar: sess.cookiesByHost }
  );
  if (res.status !== 200) {
    const failure = classifyHttpFailure(res.status, res.headers, await res.text());
    throw makeKinoError(
      failure.status === "needs_login" ? "auth_required" : "unavailable",
      failure.errorCode
    );
  }
  const { json } = await readJsonSafe(res);
  const arr = (json && Array.isArray(json.data) && json.data) || (Array.isArray(json) ? json : []);
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const it = normalizeSeriesItem(arr[i], site.appHost, "comic");
    if (it) out.push(it);
  }
  return out;
}

async function fetchHistoryForAccount(siteId, account, kind, page) {
  const site = siteOf(siteId);
  const sess = await getAccountSession(account.id);
  if (!sess) return [];
  const p = Math.max(1, Number(page) || 1);
  const res = await rawFetch("https://" + site.appHost + "/api/last-chapters?page=" + p, {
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
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const r = arr[i];
    if (!r || typeof r !== "object") continue;
    const type = normalizeType(r.type || (r.series && r.series.type) || kind);
    const slug = cleanSlug(r.series_slug || (r.series && r.series.slug) || r.slug || "");
    const title = String(r.series_name || (r.series && r.series.name) || r.title || slug);
    const item = {
      chapterId: Number(r.chapter_id || r.id || 0),
      seriesId: Number(r.series_id || (r.series && r.series.id) || 0),
      slug,
      seriesSlug: slug,
      title,
      seriesTitle: title,
      chapterName: String(r.chapter_name || r.name || ""),
      type,
      coverUrl: normalizeCoverUrl(r.cover || (r.series && r.series.cover) || "", site.appHost),
      readAt: shortDate(r.read_at || r.updated_at || ""),
    };
    if (slug) indexItem(item);
    out.push(item);
  }
  return out;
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
    siteId: String(acc.siteId),
    displayName: String(acc.displayName),
    status: String(acc.status),
    lastValidatedAt: acc.lastValidatedAt || null,
    lastErrorCode: acc.lastErrorCode || null,
  };
}

export async function proto_mangaAccounts_listAccounts(arg) {
  const accounts = await getAccountsIndex();
  const filterSite = arg && arg.siteId ? String(arg.siteId) : null;
  return accounts
    .filter((a) => !filterSite || a.siteId === filterSite)
    .map(sanitizeAccount);
}

export async function proto_mangaAccounts_getLibrary(arg) {
  const accountId = arg && arg.accountId ? String(arg.accountId) : "";
  const accounts = await getAccountsIndex();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw makeKinoError("not_found", "Cuenta no encontrada");
  const items = await fetchBookmarksForAccount(acc.siteId, acc, (arg && arg.page) || 1);
  return items.map((it) => ({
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
  const items = await fetchHistoryForAccount(
    acc.siteId,
    acc,
    (arg && arg.kind) || "comic",
    (arg && arg.page) || 1
  );
  return items.map((it) => ({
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
// Estado inicial y carga segura de datos para la pantalla
// ---------------------------------------------------------------------------
function makeDefaultState(siteId) {
  return {
    tab: "home",
    siteTab: "catalog",
    activeSiteId: SITES[siteId] ? siteId : DEFAULT_SITE_ID,
    route: "tabs",
    catalogType: "comic",
    catalogPage: 1,
    catalogDir: "asc",
    selectedGenreId: null,
    searchQuery: "",
    selectedSeries: null,
    chaptersPage: 1,
    chaptersDir: "desc",
    selectedChapter: null,
    confirmDeleteId: null,
    showAdvanced: false,
    errorText: null,
  };
}

function normalizeState(raw, fallbackSiteId) {
  const base = makeDefaultState(fallbackSiteId);
  if (!raw || typeof raw !== "object") return base;
  const siteId = SITES[raw.activeSiteId] ? raw.activeSiteId : base.activeSiteId;
  return {
    tab: raw.tab === "site" || raw.tab === "settings" ? raw.tab : "home",
    siteTab: raw.siteTab === "bookmarks" || raw.siteTab === "history" ? raw.siteTab : "catalog",
    activeSiteId: siteId,
    route: raw.route === "series" || raw.route === "reader" ? raw.route : "tabs",
    catalogType: normalizeType(raw.catalogType),
    catalogPage: Math.max(1, Number(raw.catalogPage) || 1),
    catalogDir: raw.catalogDir === "desc" ? "desc" : "asc",
    selectedGenreId: raw.selectedGenreId ? Number(raw.selectedGenreId) : null,
    searchQuery: typeof raw.searchQuery === "string" ? raw.searchQuery.slice(0, 120) : "",
    selectedSeries: raw.selectedSeries && typeof raw.selectedSeries === "object" ? raw.selectedSeries : null,
    chaptersPage: Math.max(1, Number(raw.chaptersPage) || 1),
    chaptersDir: raw.chaptersDir === "asc" ? "asc" : "desc",
    selectedChapter: raw.selectedChapter && typeof raw.selectedChapter === "object" ? raw.selectedChapter : null,
    confirmDeleteId: typeof raw.confirmDeleteId === "string" ? raw.confirmDeleteId : null,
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
      runtime.newChapters = await fetchNewChapters(state.activeSiteId, jar);
      runtime.homeLoaded = true;
    }

    if (state.tab === "site" && state.route === "tabs") {
      if (state.siteTab === "catalog") {
        if (!runtime.genresLoaded) {
          runtime.genres = await fetchGenres(state.activeSiteId);
          runtime.genresLoaded = true;
        }
        const key = [
          state.activeSiteId,
          state.catalogType,
          state.catalogPage,
          state.catalogDir,
          state.selectedGenreId || "",
          state.searchQuery,
        ].join("|");
        if (!runtime.catalogLoaded || runtime.catalogKey !== key) {
          const cat = await fetchCatalog(
            state.activeSiteId,
            {
              type: state.catalogType,
              page: state.catalogPage,
              direction: state.catalogDir,
              genreId: state.selectedGenreId,
              query: state.searchQuery,
            },
            jar
          );
          runtime.catalogItems = cat.items;
          runtime.catalogPage = cat.page;
          runtime.catalogLastPage = cat.lastPage;
          runtime.catalogKey = key;
          runtime.catalogLoaded = true;
        }
      } else if (state.siteTab === "bookmarks") {
        if (activeAccount && activeAccount.status === "connected") {
          if (!runtime.bookmarksLoaded || runtime.bookmarksAccountId !== activeAccount.id) {
            runtime.bookmarks = await fetchBookmarksForAccount(state.activeSiteId, activeAccount, 1);
            runtime.bookmarksAccountId = activeAccount.id;
            runtime.bookmarksLoaded = true;
          }
        }
      } else if (state.siteTab === "history") {
        if (activeAccount && activeAccount.status === "connected") {
          if (!runtime.historyLoaded || runtime.historyAccountId !== activeAccount.id) {
            runtime.history = await fetchHistoryForAccount(state.activeSiteId, activeAccount, "comic", 1);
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
        state.chaptersPage +
        ":" +
        state.chaptersDir +
        ":" +
        (activeAccount ? activeAccount.id : "guest");
      if (runtime.seriesDetailKey !== detailKey) {
        const loaded = await fetchSeriesDetailAndChapters(
          state.activeSiteId,
          state.selectedSeries,
          state.chaptersPage,
          state.chaptersDir,
          jar
        );
        runtime.seriesDetail = loaded.detail;
        runtime.chapters = loaded.chapters;
        runtime.chaptersPage = loaded.page;
        runtime.chaptersLastPage = loaded.lastPage;
        runtime.chaptersTotal = loaded.total;
        runtime.seriesStatus = loaded.status;
        runtime.seriesDetailKey = detailKey;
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
    state.errorText = redactText((err && (err.userMessage || err.message)) || tr(lang, "No se pudo cargar el sitio.", "Could not load site."));
  }
}

// ---------------------------------------------------------------------------
// Construcción de modales (Cambiar sitio / Géneros / Borrar cuenta)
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
      "Al cambiar de sitio se limpia el catálogo y la vista actual, pero tus cookies y cuentas quedan intactas.",
      "Switching sites clears the current catalog and view, while keeping all your cookies and accounts intact."
    ),
    buttons,
  };
}

function buildGenresSheet(selectedGenreId, lang) {
  const items = [];
  items.push({
    type: "button",
    label: tr(lang, "Todos los géneros", "All genres"),
    variant: selectedGenreId ? "secondary" : "primary",
    onTap: { event: "pick_genre", arg: "" },
  });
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

// ---------------------------------------------------------------------------
// Componentes visuales de Kino (compactos, cómodos en celular y TV)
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
    children.push({
      type: "icon",
      name: "bookmark",
      style: { color: "primary" },
    });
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

  // Encabezado compacto de estado + cambio rápido de sitio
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
    nodes.push({
      type: "banner",
      role: "warning",
      title: "",
      text: state.errorText,
      dismissible: false,
    });
  }

  nodes.push({
    type: "text",
    text: tr(lang, "Capítulos recientes en " + site.name, "Latest chapters on " + site.name),
    variant: "h3",
    bold: true,
  });

  if (runtime.newChapters.length > 0) {
    const cards = runtime.newChapters.slice(0, isTv ? 12 : 10).map((it) => buildSeriesCard(it, lang));
    nodes.push({
      type: "grid",
      columns: isTv ? 4 : 2,
      style: { gap: 10 },
      children: cards,
    });
  } else {
    nodes.push({
      type: "emptyState",
      icon: "bookmark",
      title: tr(lang, "Sin novedades cargadas", "No recent chapters loaded"),
      text: tr(
        lang,
        "Toca Actualizar arriba o entra a Explorar catálogo para ver las series.",
        "Tap Refresh above or open Browse catalog to view series."
      ),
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

  // Encabezado del sitio actual con botón cercano para cambiar de sitio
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
      { value: "history", label: tr(lang, "Historial", "History") },
    ],
    onChange: "change_site_tab",
  });

  if (state.errorText) {
    nodes.push({
      type: "banner",
      role: "warning",
      title: "",
      text: state.errorText,
      dismissible: false,
    });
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
        children: runtime.catalogItems.slice(0, isTv ? 20 : 16).map((it) => buildSeriesCard(it, lang)),
      });

      nodes.push({
        type: "row",
        wrap: false,
        style: { gap: 8 },
        children: [
          {
            type: "button",
            label: tr(lang, "Anterior", "Previous"),
            variant: "secondary",
            disabled: runtime.catalogPage <= 1,
            onTap: { event: "catalog_prev" },
          },
          {
            type: "text",
            text: tr(lang, "Pág. ", "Page ") + runtime.catalogPage + " / " + runtime.catalogLastPage,
            variant: "caption",
            weight: 1,
          },
          {
            type: "button",
            label: tr(lang, "Siguiente", "Next"),
            variant: "secondary",
            disabled: runtime.catalogPage >= runtime.catalogLastPage,
            onTap: { event: "catalog_next" },
          },
        ],
      });
    } else {
      nodes.push({
        type: "emptyState",
        icon: "search",
        title: tr(lang, "Sin resultados", "No results"),
        text: tr(
          lang,
          "Prueba otro título, quita el filtro de género o toca Actualizar.",
          "Try another title, clear the genre filter, or tap Refresh."
        ),
      });
    }
  } else if (state.siteTab === "bookmarks") {
    if (!activeAccount || activeAccount.status !== "connected") {
      nodes.push({
        type: "emptyState",
        icon: "lock",
        title: tr(lang, "Conecta tu cuenta", "Connect your account"),
        text: tr(
          lang,
          "Para ver y abrir tus favoritos en " + site.name + ", inicia sesión en la pestaña Configuración.",
          "To view and open your bookmarks on " + site.name + ", sign in inside the Settings tab."
        ),
      });
      nodes.push({
        type: "button",
        label: tr(lang, "Ir a Configuración", "Go to Settings"),
        variant: "primary",
        onTap: { event: "nav_tab", arg: "settings" },
      });
    } else if (runtime.bookmarks.length === 0) {
      nodes.push({
        type: "emptyState",
        icon: "bookmark",
        title: tr(lang, "Sin favoritos aún", "No bookmarks yet"),
        text: tr(
          lang,
          "Entra a cualquier serie del catálogo y toca Guardar en favoritos.",
          "Open any series from the catalog and tap Bookmark."
        ),
      });
    } else {
      nodes.push({
        type: "grid",
        columns: isTv ? 4 : 2,
        style: { gap: 10 },
        children: runtime.bookmarks.slice(0, 24).map((it) => buildSeriesCard(it, lang)),
      });
    }
  } else {
    if (!activeAccount || activeAccount.status !== "connected") {
      nodes.push({
        type: "emptyState",
        icon: "lock",
        title: tr(lang, "Conecta tu cuenta", "Connect your account"),
        text: tr(
          lang,
          "Inicia sesión en Configuración para ver tu historial de lectura.",
          "Sign in inside Settings to see your reading history."
        ),
      });
      nodes.push({
        type: "button",
        label: tr(lang, "Ir a Configuración", "Go to Settings"),
        variant: "primary",
        onTap: { event: "nav_tab", arg: "settings" },
      });
    } else if (runtime.history.length === 0) {
      nodes.push({
        type: "emptyState",
        icon: "schedule",
        title: tr(lang, "Historial vacío", "No reading history"),
        text: tr(
          lang,
          "Los capítulos que marques como leídos aparecerán aquí.",
          "Chapters you mark as read will show up here."
        ),
      });
    } else {
      for (let i = 0; i < runtime.history.length && i < 30; i++) {
        const h = runtime.history[i];
        const key = indexItem(h);
        nodes.push({
          type: "card",
          variant: "plain",
          canRequestFocus: true,
          children: [
            {
              type: "listTile",
              title: h.seriesTitle,
              subtitle:
                (h.chapterName ? tr(lang, "Cap. ", "Ch. ") + h.chapterName : "") +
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
    headerChildren.push({
      type: "text",
      text: detail.genres.join(" · "),
      variant: "caption",
    });
  }
  if (detail.summary) {
    headerChildren.push({
      type: "text",
      text: detail.summary,
      variant: "body",
      maxLines: 6,
    });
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
      text: tr(
        lang,
        "Inicia sesión en Configuración si quieres guardar favoritos o marcar capítulos.",
        "Sign in inside Settings to bookmark series or mark chapters read."
      ),
      variant: "caption",
    });
  }

  nodes.push({
    type: "card",
    variant: "plain",
    style: { gap: 10 },
    children: headerChildren,
  });

  if (state.errorText) {
    nodes.push({
      type: "banner",
      role: "warning",
      title: "",
      text: state.errorText,
      dismissible: false,
    });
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
      text: tr(lang, "Toca Actualizar o abre el sitio en la ventana web.", "Tap Refresh or open the site in the web window."),
    });
  } else {
    for (let i = 0; i < runtime.chapters.length; i++) {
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
                  ch.publishedAt
                    ? { type: "text", text: ch.publishedAt, variant: "caption" }
                    : null,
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

    if (runtime.chaptersLastPage > 1) {
      nodes.push({
        type: "row",
        style: { gap: 8 },
        children: [
          {
            type: "button",
            label: tr(lang, "Anterior", "Previous"),
            variant: "secondary",
            disabled: runtime.chaptersPage <= 1,
            onTap: { event: "chapters_prev" },
          },
          {
            type: "text",
            text: tr(lang, "Pág. ", "Page ") + runtime.chaptersPage + " / " + runtime.chaptersLastPage,
            variant: "caption",
            weight: 1,
          },
          {
            type: "button",
            label: tr(lang, "Siguiente", "Next"),
            variant: "secondary",
            disabled: runtime.chaptersPage >= runtime.chaptersLastPage,
            onTap: { event: "chapters_next" },
          },
        ],
      });
    }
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
    nodes.push({
      type: "banner",
      role: "info",
      title: "",
      text: runtime.chapterPagesNotice,
      dismissible: false,
    });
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
    nodes.push({
      type: "banner",
      role: "warning",
      title: "",
      text: state.errorText,
      dismissible: false,
    });
  }

  for (let i = 0; i < SITE_ORDER.length; i++) {
    const siteId = SITE_ORDER[i];
    const site = SITES[siteId];
    const siteAccounts = accounts.filter((a) => a.siteId === siteId);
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
            variant: siteId === state.activeSiteId ? "primary" : "secondary",
            onTap: { event: "connect_account", arg: siteId },
          },
          {
            type: "button",
            label: tr(lang, "Usar este sitio", "Use this site"),
            variant: "text",
            onTap: { event: "switch_site", arg: siteId },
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

      cardChildren.push({
        type: "listTile",
        title: acc.displayName + (isCurrent ? " ✓" : ""),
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
    type: "button",
    label: tr(lang, "Opciones avanzadas (respaldo manual)", "Advanced options (manual fallback)"),
    variant: "text",
    onTap: { event: "toggle_advanced" },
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
// Entrada principal de la pantalla (`screen`)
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
    // Vistas con Tab Bar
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
// Flujo de conexión / verificación con ventana web de Kino
// ---------------------------------------------------------------------------
async function connectViaVisualBrowser(siteId, existingAccountId, mode, lang) {
  const site = siteOf(siteId);
  if (!kino.visualBrowser || typeof kino.visualBrowser.open !== "function") {
    return {
      ok: false,
      error: tr(lang, "La ventana web no está disponible en este aparato.", "Web window is unavailable on this device."),
    };
  }

  const startUrl = "https://" + site.authHost + "/login";
  const result = await kino.visualBrowser.open({
    url: startUrl,
    title: site.name,
    userAgent: "browser",
    clearCookies: mode !== "verify",
    collect: {
      cookies: ["https://" + site.authHost, "https://" + site.appHost],
      cookiePaths: ["/", "/api"],
    },
  });

  if (!result || result.status === "cancelled") {
    return { ok: false, error: null };
  }
  if (result.status !== "done") {
    return {
      ok: false,
      error: tr(lang, "No se completó el inicio de sesión.", "Sign in was not completed."),
    };
  }

  const prevSession = existingAccountId ? await getAccountSession(existingAccountId) : null;
  const jar = prevSession && mode === "verify" ? Object.assign({}, prevSession.cookiesByHost) : {};
  const rawCookies = Array.isArray(result.cookies) ? result.cookies : [];
  for (let i = 0; i < rawCookies.length; i++) {
    const c = rawCookies[i];
    if (!c || !c.name) continue;
    const domain = String(c.domain || site.authHost).toLowerCase();
    applyCookiesToJar(jar, domain, [{ name: c.name, value: c.value }]);
  }

  await syncSso(site, jar);
  const check = await validateSession(siteId, jar);

  const accounts = await getAccountsIndex();
  const now = new Date().toISOString();
  let targetId = existingAccountId;

  if (targetId) {
    const idx = accounts.findIndex((a) => a.id === targetId);
    if (idx >= 0) {
      accounts[idx].status = check.status;
      accounts[idx].lastErrorCode = check.errorCode;
      accounts[idx].lastValidatedAt = now;
      if (check.displayName) accounts[idx].displayName = check.displayName;
    }
  } else {
    targetId = safeId("acc");
    accounts.push({
      id: targetId,
      siteId,
      displayName: check.displayName || site.name,
      status: check.status,
      lastValidatedAt: now,
      lastErrorCode: check.errorCode,
    });
  }

  await saveAccountsIndex(accounts);
  await saveAccountSession(targetId, { cookiesByHost: jar, updatedAt: now });

  const prefs = await getPrefs();
  prefs.activeAccountBySite[siteId] = targetId;
  await savePrefs(prefs);

  // Invalidar listas dependientes de cuenta
  runtime.bookmarksLoaded = false;
  runtime.historyLoaded = false;
  runtime.seriesDetailKey = "";

  return {
    ok: check.ok,
    error: check.ok ? null : statusLabel(check.status, lang),
  };
}

// ---------------------------------------------------------------------------
// Eventos de pantalla (`screenEvent`)
// ---------------------------------------------------------------------------
export async function screenEvent(event, ctx) {
  const lang = resolveLang(ctx);
  const prefs = await getPrefs();
  const state = normalizeState(ctx && ctx.state, prefs.activeSiteId);
  const name = event && event.name ? String(event.name) : "open";
  const argObj = parseArg(event && event.arg, event && event.args);
  const argValue =
    event && event.value !== undefined
      ? String(event.value)
      : argObj.value !== undefined
        ? String(argObj.value)
        : "";
  const inputs = (ctx && ctx.inputs) || (event && event.inputs) || {};

  let dialog = null;
  let sheet = null;
  let toast = null;
  state.errorText = null;

  // Abrir el modal pequeño para cambiar de sitio
  if (name === "open_site_switcher") {
    return { state, dialog: buildSiteSwitcherDialog(state.activeSiteId, lang) };
  }

  // CAMBIAR DE SITIO: borra TODO lo del sitio anterior excepto las cookies.
  if (name === "switch_site") {
    const nextSiteId = SITES[argValue] ? argValue : SITES[argObj.siteId] ? argObj.siteId : state.activeSiteId;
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
      toast: tr(lang, "Cambiado a " + siteOf(nextSiteId).name, "Switched to " + siteOf(nextSiteId).name),
    };
  }

  if (name === "nav_tab") {
    const nextTab = argValue === "site" || argValue === "settings" ? argValue : "home";
    state.tab = nextTab;
    state.route = "tabs";
  } else if (name === "open_bookmarks_tab") {
    state.tab = "site";
    state.siteTab = "bookmarks";
    state.route = "tabs";
  } else if (name === "change_site_tab") {
    state.siteTab = argValue === "bookmarks" || argValue === "history" ? argValue : "catalog";
    state.route = "tabs";
  } else if (name === "nav_back") {
    if (state.route === "reader") state.route = "series";
    else state.route = "tabs";
  } else if (name === "refresh_current") {
    if (state.route === "series") runtime.seriesDetailKey = "";
    else if (state.route === "reader") runtime.chapterPagesKey = "";
    else if (state.tab === "home") runtime.homeLoaded = false;
    else if (state.siteTab === "catalog") runtime.catalogLoaded = false;
    else if (state.siteTab === "bookmarks") runtime.bookmarksLoaded = false;
    else if (state.siteTab === "history") runtime.historyLoaded = false;
  } else if (name === "submit_search") {
    const rawQ = inputs.search_q !== undefined ? String(inputs.search_q) : argValue;
    state.searchQuery = rawQ.trim().slice(0, 120);
    state.catalogPage = 1;
    runtime.catalogLoaded = false;
  } else if (name === "set_catalog_type") {
    state.catalogType = normalizeType(argValue);
    state.catalogPage = 1;
    runtime.catalogLoaded = false;
  } else if (name === "open_genres_sheet") {
    if (!runtime.genresLoaded) {
      runtime.genres = await fetchGenres(state.activeSiteId);
      runtime.genresLoaded = true;
    }
    sheet = buildGenresSheet(state.selectedGenreId, lang);
  } else if (name === "pick_genre") {
    state.selectedGenreId = argValue ? Number(argValue) : null;
    state.catalogPage = 1;
    runtime.catalogLoaded = false;
  } else if (name === "clear_filters") {
    state.searchQuery = "";
    state.selectedGenreId = null;
    state.catalogPage = 1;
    runtime.catalogLoaded = false;
  } else if (name === "catalog_prev") {
    state.catalogPage = Math.max(1, state.catalogPage - 1);
    runtime.catalogLoaded = false;
  } else if (name === "catalog_next") {
    state.catalogPage = Math.min(runtime.catalogLastPage || 1, state.catalogPage + 1);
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
      state.chaptersPage = 1;
      state.route = "series";
      runtime.seriesDetailKey = "";
    }
  } else if (name === "toggle_chapters_dir") {
    state.chaptersDir = state.chaptersDir === "desc" ? "asc" : "desc";
    state.chaptersPage = 1;
    runtime.seriesDetailKey = "";
  } else if (name === "chapters_prev") {
    state.chaptersPage = Math.max(1, state.chaptersPage - 1);
    runtime.seriesDetailKey = "";
  } else if (name === "chapters_next") {
    state.chaptersPage = Math.min(runtime.chaptersLastPage || 1, state.chaptersPage + 1);
    runtime.seriesDetailKey = "";
  } else if (name === "open_chapter") {
    const parts = argValue.split("|");
    const chId = Number(parts[0]) || 0;
    const chName = parts[1] || String(chId);
    state.selectedChapter = { id: chId, name: chName };
    state.route = "reader";
    runtime.chapterPagesKey = "";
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
    const ch = state.selectedChapter;
    if (s && ch && kino.visualBrowser && typeof kino.visualBrowser.open === "function") {
      const chUrl =
        "https://" +
        site.appHost +
        "/series/" +
        encodeURIComponent(seriesPathSlug(s.type, s.slug)) +
        "/capitulo/" +
        encodeURIComponent(String(ch.name || ch.id));
      await kino.visualBrowser.open({
        url: chUrl,
        title: s.title + " · " + ch.name,
        userAgent: "browser",
        clearCookies: false,
      });
    }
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
  } else if (name === "toggle_series_like") {
    const accounts = await getAccountsIndex();
    const acc = getActiveAccount(accounts, prefs, state.activeSiteId);
    if (!acc || acc.status !== "connected") {
      toast = tr(lang, "Conecta tu cuenta en Ajustes primero.", "Connect your account in Settings first.");
    } else if (state.selectedSeries) {
      const next = !runtime.seriesStatus.liked;
      try {
        const ok = await postLike(state.activeSiteId, acc, state.selectedSeries.id, next, state.selectedSeries.type);
        if (ok) runtime.seriesStatus.liked = next;
      } catch {
        toast = tr(lang, "No se pudo actualizar Me gusta.", "Could not update Like.");
      }
    }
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
          toast = tr(lang, "Capítulo marcado como leído.", "Chapter marked as read.");
        }
      }
    }
  } else if (name === "connect_account") {
    const siteId = SITES[argObj.siteId || argValue] ? (argObj.siteId || argValue) : state.activeSiteId;
    const res = await connectViaVisualBrowser(siteId, null, "connect", lang);
    if (res.error) state.errorText = res.error;
    else if (res.ok) toast = tr(lang, "Cuenta conectada.", "Account connected.");
  } else if (name === "verify_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) {
      const res = await connectViaVisualBrowser(acc.siteId, acc.id, "verify", lang);
      if (res.error) state.errorText = res.error;
      else if (res.ok) toast = tr(lang, "Verificación completada.", "Verification complete.");
    }
  } else if (name === "relogin_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) {
      const res = await connectViaVisualBrowser(acc.siteId, acc.id, "connect", lang);
      if (res.error) state.errorText = res.error;
      else if (res.ok) toast = tr(lang, "Sesión renovada.", "Session renewed.");
    }
  } else if (name === "revalidate_account") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const idx = accounts.findIndex((a) => a.id === targetId);
    if (idx >= 0) {
      const sess = await getAccountSession(targetId);
      const jar = (sess && sess.cookiesByHost) || {};
      const check = await validateSession(accounts[idx].siteId, jar);
      accounts[idx].status = check.status;
      accounts[idx].lastErrorCode = check.errorCode;
      accounts[idx].lastValidatedAt = new Date().toISOString();
      if (check.displayName) accounts[idx].displayName = check.displayName;
      await saveAccountsIndex(accounts);
      toast = statusLabel(check.status, lang);
    }
  } else if (name === "select_account") {
    const parts = argValue.split("|");
    const siteId = parts[0];
    const accId = parts[1];
    if (SITES[siteId] && accId) {
      prefs.activeAccountBySite[siteId] = accId;
      await savePrefs(prefs);
      runtime.bookmarksLoaded = false;
      runtime.historyLoaded = false;
      runtime.seriesDetailKey = "";
      toast = tr(lang, "Cuenta activa actualizada.", "Active account updated.");
    }
  } else if (name === "ask_delete") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const acc = accounts.find((a) => a.id === targetId);
    if (acc) dialog = buildDeleteConfirmDialog(acc, lang);
  } else if (name === "do_delete") {
    const targetId = argObj.accountId || argValue;
    const accounts = await getAccountsIndex();
    const filtered = accounts.filter((a) => a.id !== targetId);
    await saveAccountsIndex(filtered);
    await removeAccountSession(targetId);
    runtime.bookmarksLoaded = false;
    runtime.historyLoaded = false;
    toast = tr(lang, "Cuenta eliminada.", "Account deleted.");
  } else if (name === "toggle_advanced") {
    state.showAdvanced = !state.showAdvanced;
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
      await syncSso(site, jar);
      const check = await validateSession(state.activeSiteId, jar);
      const accounts = await getAccountsIndex();
      const id = safeId("acc");
      const now = new Date().toISOString();
      accounts.push({
        id,
        siteId: state.activeSiteId,
        displayName: label || check.displayName || site.name,
        status: check.status,
        lastValidatedAt: now,
        lastErrorCode: check.errorCode,
      });
      await saveAccountsIndex(accounts);
      await saveAccountSession(id, { cookiesByHost: jar, updatedAt: now });
      prefs.activeAccountBySite[state.activeSiteId] = id;
      await savePrefs(prefs);
      state.showAdvanced = false;
      toast = check.ok
        ? tr(lang, "Cuenta validada y guardada.", "Account validated and saved.")
        : statusLabel(check.status, lang);
    }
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
