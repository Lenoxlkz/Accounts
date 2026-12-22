# OlympusScan

## api_client.ts

```typescript
/**
 * Cliente API generado con rae-web (modo manual).
 * Proyecto: OlympusScan
 * Endpoints: 226 llamadas observadas → 44 operaciones
 *
 * UNA función por operación: las llamadas que comparten método y ruta
 * se consolidan con la unión de sus parámetros (los valores observados
 * van como defecto). Respuestas 204/205/304 → null. Errores tipados:
 * ApiError (HTTP), ApiTimeoutError, ApiParseError, ApiValidationError.
 * Cada respuesta JSON se valida en runtime contra la forma observada
 * (los campos que no estaban en todas las capturas son opcionales).
 *
 * Uso recomendado (una instancia por app/tenant):
 *   const api = createApiClient({ baseUrl: "https://…" });
 *   const list = await api.getApiMangas({ order: "new" });
 * Las funciones exportadas (getApiMangas…) usan el cliente global
 * configurable con setBaseUrl(), mantenido por compatibilidad.
 */

const COOKIE: string = "nuxt-session=";

/** Configuración del cliente (una instancia por app/tenant). */
export interface ApiClientOptions {
  /** URL base absoluta (http/https). Se valida al crear la instancia. */
  baseUrl: string;
  /** Confirmar escrituras: sin true, todo POST/PUT/PATCH/DELETE lanza ApiWriteGuardError ANTES de tocar la red (def. false). */
  confirmWrites?: boolean;
  /** Timeout por petición en ms, incluida la LECTURA del cuerpo (def. 10000). 0 lo desactiva. */
  timeoutMs?: number;
  /** Reintentos máximos para GET/HEAD ante 429/502/503/504 (0–3, def. 1). */
  retries?: number;
  /** fetch inyectable (tests, proxies, undici). */
  fetchImpl?: typeof fetch;
  /** Si se define, solo se aceptan estos hosts en baseUrl (allowlist). */
  allowHosts?: string[];
}

/** Escritura bloqueada por la guarda: se lanza ANTES de tocar la red (no hubo fetch). */
export class ApiWriteGuardError extends Error {
  constructor(
    public readonly operation: string,
    hint: string,
  ) {
    super(`Escritura bloqueada: ${operation}. ${hint}`);
    this.name = "ApiWriteGuardError";
  }
}
/** Host no autorizado (allowHosts): baseUrl en el constructor o la URL final de un request. */
export class ApiHostError extends Error {
  constructor(
    public readonly host: string,
    allowHosts: string[],
  ) {
    super(`Host no autorizado: ${host} (allowHosts: ${allowHosts.join(", ")})`);
    this.name = "ApiHostError";
  }
}


/** Error HTTP: estado, ruta y cuerpo truncado (2 KB máx.). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    /** Cuerpo truncado a 2 KB. Redacta datos sensibles antes de registrar. */
    public readonly body: string,
    /** Id de correlación si el servidor envió x-request-id / request-id. */
    public readonly requestId: string | null = null,
  ) {
    super(`HTTP ${status} en ${path}${requestId ? ` [${requestId}]` : ""}`); // sin cuerpo: evita filtrar datos en logs
    this.name = "ApiError";
  }
}

/** La petición (o la lectura de su cuerpo) superó el timeout configurado. */
export class ApiTimeoutError extends Error {
  constructor(public readonly path: string, public readonly timeoutMs: number) {
    super(`Timeout de ${timeoutMs} ms en ${path}`);
    this.name = "ApiTimeoutError";
  }
}

/** La respuesta no es JSON válido cuando el contrato espera JSON. */
export class ApiParseError extends Error {
  constructor(public readonly path: string, public readonly causa: string) {
    super(`Respuesta no parseable como JSON en ${path}: ${causa}`);
    this.name = "ApiParseError";
  }
}

/** La respuesta no tiene la forma observada (contrato cambiado). */
export class ApiValidationError extends Error {
  constructor(
    public readonly path: string,
    public readonly issues: string[],
  ) {
    super(`Respuesta de ${path} no coincide con el contrato observado: ${issues.join("; ")}`);
    this.name = "ApiValidationError";
  }
}

/** Esquema de forma: {__array} = array, {__opt} = opcional, {__empty_object} = objeto sin claves observadas, {__either} = unión (basta que una alternativa valide). */
export type Shape = null | "string" | "number" | "boolean" | string[]
  | { __array: Shape } | { __opt: Shape; __nullable?: boolean }
  | { __empty_object: true } | { __either: Shape[] } | { [k: string]: Shape };

/**
 * Valida la respuesta contra la forma observada mergeada. Tolerante por
 * diseño: solo son error los campos REQUERIDOS ausentes o con tipo
 incompatible; los opcionales (? en el tipo) pueden faltar o ser null;
 * los campos extra del servidor se aceptan (evolución compatible).
 * Exportada para check_fixture.ts y la suite de comportamiento.
 */
export function validate(value: unknown, shape: Shape, path: string, issues: string[]): void {
  if (shape === null || shape === undefined) return;
  if (Array.isArray(shape)) {
    if (!shape.includes(typeof value as never)) issues.push(`${path}: esperaba ${shape.join("|")}, llegó ${value === null ? "null" : typeof value}`);
    return;
  }
  if (typeof shape === "string") {
    if (typeof value !== shape) issues.push(`${path}: esperaba ${shape}, llegó ${value === null ? "null" : typeof value}`);
    return;
  }
  if ("__either" in shape) {
    // unión: basta con que UNA alternativa valide sin errores
    const alts = (shape as { __either: Shape[] }).__either.map((alt: Shape) => { const i: string[] = []; validate(value, alt, path, i); return i; });
    if (!alts.some((i: string[]) => i.length === 0)) issues.push(`${path}: no coincide con ninguna forma observada (${alts.map((i: string[]) => i[0]).join(" | ")})`);
    return;
  }
  if ("__opt" in shape) {
    if (value === undefined || value === null) {
      if (value === null && !shape.__nullable) issues.push(`${path}: null no observado`);
      return;
    }
    validate(value, shape.__opt, path, issues);
    return;
  }
  if ("__array" in shape) {
    if (!Array.isArray(value)) {
      issues.push(`${path}: esperaba array, llegó ${value === null ? "null" : typeof value}`);
      return;
    }
    value.forEach((item, i) => validate(item, shape.__array, `${path}[${i}]`, issues));
    return;
  }
  if ("__empty_object" in shape) {
    // cuerpo observado sin claves usables: solo se exige objeto
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      issues.push(`${path}: esperaba objeto, llegó ${value === null ? "null" : typeof value}`);
    }
    return;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.push(`${path}: esperaba objeto, llegó ${value === null ? "null" : typeof value}`);
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(shape)) {
    const sub = (shape as Record<string, Shape>)[key];
    const optional = sub !== null && typeof sub === "object" && !Array.isArray(sub) && "__opt" in sub;
    if (!(key in obj) || obj[key] === undefined) {
      if (!optional) issues.push(`${path}.${key}: falta en la respuesta`); // opcional: puede faltar
    } else {
      validate(obj[key], sub, `${path}.${key}`, issues);
    }
  }
}

/**
 * Cliente configurado por instancia: transporte endurecido (timeout
 * que cubre también la lectura del cuerpo, reintentos idempotentes,
 * errores tipados) y TODAS las operaciones de la API como métodos.
 */
export class ApiClient {
  readonly baseUrl: string;
  /** Confirmación de escrituras: false por defecto; los POST/PUT/PATCH/DELETE lanzan antes de tocar la red. */
  confirmWrites: boolean;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly doFetch: typeof fetch;
  private readonly allowHosts: string[] | null;

  constructor(opts: ApiClientOptions) {
    const url = new URL(opts.baseUrl); // valida el formato
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error(`Protocolo no permitido: ${url.protocol} (solo http/https)`);
    }
    if (opts.allowHosts && !opts.allowHosts.includes(url.hostname)) {
      throw new ApiHostError(url.hostname, opts.allowHosts);
    }
    this.baseUrl = url.origin + url.pathname.replace(/\/$/, "");
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.confirmWrites = opts.confirmWrites === true;
    this.retries = Math.max(0, Math.min(3, opts.retries ?? 1));
    this.doFetch = opts.fetchImpl ?? fetch;
    this.allowHosts = opts.allowHosts ?? null;
  }

  /** Transporte central: timeout (incluida la lectura del cuerpo), reintentos idempotentes, errores tipados. */
  async request<T>(
    method: string,
    path: string,
    shape: Shape,
    init: RequestInit & { query?: Record<string, string | null> } = {},
  ): Promise<T> {
    // guarda de escrituras: ANTES de construir la URL o tocar la red
    if (!this.confirmWrites && !["GET", "HEAD"].includes(method)) {
      throw new ApiWriteGuardError(`${method} ${path}`, "confirmWrites no está activado: usa createApiClient({ confirmWrites: true }) o setConfirmWrites(true), y asegúrate de apuntar a staging");
    }
    const url = new URL(path, this.baseUrl + "/");
    // R10: allowHosts se aplica a la URL FINAL de ESTA petición (no solo
    // a baseUrl): una operación de otro host (URL absoluta, iframes/CDN)
    // solo se permite si su host está autorizado explícitamente.
    if (this.allowHosts && !this.allowHosts.includes(url.hostname)) {
      throw new ApiHostError(url.hostname, this.allowHosts);
    }
    // L-6: null = "no enviar esta clave" (default de variante sin esa query)
    if (init.query) for (const [k, v] of Object.entries(init.query)) if (v !== null && v !== undefined) url.searchParams.set(k, v);
    const idempotent = method === "GET" || method === "HEAD";
    const maxAttempts = idempotent ? this.retries + 1 : 1;
    const RETRYABLE = new Set([429, 502, 503, 504]);
    const MAX_ERROR_BODY = 2048;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const userSignal = init.signal as AbortSignal | undefined;
      const timeoutCtrl = this.timeoutMs > 0 ? new AbortController() : null;
      const timer = this.timeoutMs > 0
        ? setTimeout(() => timeoutCtrl!.abort(), this.timeoutMs)
        : null;
      const onUserAbort = () => timeoutCtrl?.abort();
      userSignal?.addEventListener("abort", onUserAbort, { once: true });
      // NOTA: el temporizador NO se limpia al llegar las cabeceras:
      // cubre también resp.text()/JSON.parse para que un cuerpo que se
      // atasca a mitad de envío caiga en ApiTimeoutError igualmente.
      // OJO: abort() no interrumpe por sí solo un resp.text() ya en curso
      // cuando el cuerpo es un stream local (fetch real sí corta el socket,
      // pero un Response construido/fixture no está conectado al signal),
      // así que se compite la lectura contra el aborto con Promise.race.
      const guard = async <R>(run: () => Promise<R>): Promise<R> => {
        const read = run();
        const failFast = (timeoutCtrl?.signal ?? userSignal)
          ? new Promise<never>((_, rej) => {
              const onAbort = () => rej(userSignal?.aborted && !timeoutCtrl?.signal.aborted
                ? new DOMException("aborted", "AbortError")
                : new ApiTimeoutError(path, this.timeoutMs));
              const sig = timeoutCtrl?.signal ?? userSignal!;
              if (sig.aborted) onAbort();
              else sig.addEventListener("abort", onAbort, { once: true });
              read.catch(() => {}); // evita unhandled rejection en la carrera
            })
          : null;
        try {
          return await (failFast ? Promise.race([read, failFast]) : read);
        } catch (err) {
          if (userSignal?.aborted) throw err; // cancelación del usuario: no reinterpretar
          if (timeoutCtrl?.signal.aborted) throw new ApiTimeoutError(path, this.timeoutMs);
          throw err;
        }
      };
      let resp: Response;
      try {
        resp = await this.doFetch(url, {
          ...init,
          method,
          signal: timeoutCtrl ? timeoutCtrl.signal : userSignal,
          headers: {
            ...(COOKIE ? { Cookie: COOKIE } : {}),
            ...(init.headers as Record<string, string> | undefined),
          },
        });
      } catch (err) {
        if (timer) clearTimeout(timer);
        userSignal?.removeEventListener("abort", onUserAbort);
        if (userSignal?.aborted) throw err;
        if (timeoutCtrl?.signal.aborted) {
          if (idempotent && attempt < maxAttempts) { lastError = new ApiTimeoutError(path, this.timeoutMs); continue; }
          throw new ApiTimeoutError(path, this.timeoutMs);
        }
        if (idempotent && attempt < maxAttempts) { lastError = err; continue; }
        throw err;
      }
      try {
        // 304 no es "ok" para fetch pero SÍ es respuesta válida sin cuerpo
        if (resp.status === 304 || resp.status === 204 || resp.status === 205) return null as T;
        if (!resp.ok) {
          const requestId = resp.headers.get("x-request-id") ?? resp.headers.get("request-id");
          let detail = "";
          try { detail = (await guard(() => resp.text())).slice(0, MAX_ERROR_BODY); } catch { /* ilegible */ }
          const err = new ApiError(resp.status, url.pathname + url.search, detail, requestId);
          if (idempotent && RETRYABLE.has(resp.status) && attempt < maxAttempts) {
            // Retry-After: segundos ("120") o fecha HTTP (RFC 9110 §10.7.3)
            const raRaw = resp.headers.get("retry-after");
            let raMs = Number(raRaw) * 1000;
            if (!Number.isFinite(raMs) && raRaw) {
              const at = Date.parse(raRaw); // fecha HTTP: "Wed, 21 Oct 2015 07:28:00 GMT"
              if (Number.isFinite(at)) raMs = Math.max(0, at - Date.now());
            }
            const backoff = Math.min(8000, 400 * 2 ** (attempt - 1)) + Math.random() * 250;
            await new Promise((r) => setTimeout(r, Number.isFinite(raMs) && raMs > 0 ? raMs : backoff));
            lastError = err;
            continue;
          }
          throw err;
        }
        // cuerpo vacío: texto primero, sin fiarse de content-length
        const text = await guard(() => resp.text());
        if (!text) return null as T;
        const ct = (resp.headers.get("content-type") ?? "").toLowerCase();
        const isJson = ct.includes("json") || ct.includes("+json");
        if (isJson || shape !== null) {
          let data: unknown;
          try {
            data = JSON.parse(text);
          } catch (err) {
            throw new ApiParseError(path, (err as Error).message);
          }
          const issues: string[] = [];
          validate(data, shape, "$", issues);
          if (issues.length) throw new ApiValidationError(path, issues.slice(0, 5));
          return data as T; // forma validada contra el esquema mergeado
        }
        return text as unknown as T;
      } finally {
        if (timer) clearTimeout(timer); // tras leer y procesar el cuerpo
        userSignal?.removeEventListener("abort", onUserAbort);
      }
    }
    throw lastError;
  }

  /** GET https://olympusxyz.com/, consolidando 3 llamadas observadas — estado observado 200. */
  get({ forceSetTheme = null, forceSetReaderSettings = null, sso = null, signal }: { forceSetTheme?: string | null; forceSetReaderSettings?: string | null; sso?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "https://olympusxyz.com/", null, {
    query: { "forceSetTheme": forceSetTheme == null ? null : String(forceSetTheme), "forceSetReaderSettings": forceSetReaderSettings == null ? null : String(forceSetReaderSettings), "sso": sso == null ? null : String(sso) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "cache-control": "max-age=0",
      "priority": "u=0, i",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://up.swordflake.com/api/event, consolidando 42 llamadas observadas — estado observado 202. */
  postApiEvent({ n = "pageview", v = 37, u = "https://olympusxyz.com/", d = "olympus", r = null, signal }: { n?: string; v?: number; u?: string; d?: string; r?: null; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("POST", "https://up.swordflake.com/api/event", null, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "text/plain",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "n": n, "v": v, "u": u, "d": d, "r": r }),
    signal,
  });
  }

  /** GET https://challenges.cloudflare.com/cdn-cgi/{cdn_cgi}/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal — estado observado 200. */
  getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi({ lang = "auto", cdnCgi = "challenge-platform", signal }: { lang?: string; cdnCgi?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", `https://challenges.cloudflare.com/cdn-cgi/${encodeURIComponent(String(cdnCgi))}/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal`, null, {
    query: { "lang": lang == null ? null : String(lang) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "iframe",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "sec-fetch-storage-access": "active",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://olympusxyz.com/api/login — estado observado 200. */
  postApiLogin({ email = "maradaitzenn@gmail.com", password = "Di.CC2B5upePe5n", remember = false, turnstileToken = "XXXX.DUMMY.TOKEN.XXXX", signal }: { email?: string; password?: string; remember?: boolean; turnstileToken?: string; signal?: AbortSignal } = {}): Promise<PostApiLoginResponse> {
  return this.request<PostApiLoginResponse>("POST", "https://olympusxyz.com/api/login", SHAPE_PostApiLoginResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "email": email, "password": password, "remember": remember, "turnstile_token": turnstileToken }),
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/user, consolidando 8 llamadas observadas — estado observado 200. */
  getApiUser({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiUserResponse> {
  return this.request<GetApiUserResponse>("GET", "https://olympusxyz.com/api/user", SHAPE_GetApiUserResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/user/{user}, consolidando 12 llamadas observadas — estado observado 200. */
  getApiUserByUser({ page = null, user = "comic-chapters", signal }: { page?: string | null; user?: string; signal?: AbortSignal } = {}): Promise<GetApiUserByUserResponse> {
  return this.request<GetApiUserByUserResponse>("GET", `https://olympusxyz.com/api/user/${encodeURIComponent(String(user))}`, SHAPE_GetApiUserByUserResponse, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/last-chapters, consolidando 3 llamadas observadas — estado observado 200. */
  getApiLastChapters({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiLastChaptersResponse> {
  return this.request<GetApiLastChaptersResponse>("GET", "https://olympusxyz.com/api/last-chapters", SHAPE_GetApiLastChaptersResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/perfil, consolidando 2 llamadas observadas — estado observado 200. */
  getPerfil({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "https://olympusxyz.com/perfil", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/series/{serie}, consolidando 2 llamadas observadas — estado observado 200. */
  getSeriesBySerie({ serie = "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", `https://olympusxyz.com/series/${encodeURIComponent(String(serie))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/perfil",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/series/{serie}/chapters, consolidando 3 llamadas observadas — estado observado 200. */
  getApiSeriesChaptersBySerie({ page = "1", direction = "desc", type = "comic", serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { page?: string; direction?: string; type?: string; serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesChaptersBySerieResponse> {
  return this.request<GetApiSeriesChaptersBySerieResponse>("GET", `https://olympusxyz.com/api/series/${encodeURIComponent(String(serie))}/chapters`, SHAPE_GetApiSeriesChaptersBySerieResponse, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://olympusxyz.com/api/sso/code, consolidando 2 llamadas observadas — estado observado 200. */
  postApiSsoCode({ signal }: { signal?: AbortSignal } = {}): Promise<PostApiSsoCodeResponse> {
  return this.request<PostApiSsoCodeResponse>("POST", "https://olympusxyz.com/api/sso/code", SHAPE_PostApiSsoCodeResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/sso/consume, consolidando 2 llamadas observadas — estado observado 302. */
  getApiSsoConsume({ code = "45c9d15b-208a-42b3-bfaf-c4e6435124c7", to = "/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D", signal }: { code?: string; to?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "/api/sso/consume", null, {
    query: { "code": code == null ? null : String(code), "to": to == null ? null : String(to) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/series/{serie}/status, consolidando 3 llamadas observadas — estado observado 200. */
  getApiSeriesStatusBySerie({ serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesStatusBySerieResponse> {
  return this.request<GetApiSeriesStatusBySerieResponse>("GET", `https://olympusxyz.com/api/series/${encodeURIComponent(String(serie))}/status`, SHAPE_GetApiSeriesStatusBySerieResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/series/{serie}, consolidando 7 llamadas observadas — estado observado 200. */
  getSeriesBySerie2({ forceSetTheme = "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings = "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso = "ok", serie = "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { forceSetTheme?: string; forceSetReaderSettings?: string; sso?: string; serie?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", `/series/${encodeURIComponent(String(serie))}`, null, {
    query: { "forceSetTheme": forceSetTheme == null ? null : String(forceSetTheme), "forceSetReaderSettings": forceSetReaderSettings == null ? null : String(forceSetReaderSettings), "sso": sso == null ? null : String(sso) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/user, consolidando 23 llamadas observadas — estado observado 200. */
  getApiUser2({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiUser2Response> {
  return this.request<GetApiUser2Response>("GET", "/api/user", SHAPE_GetApiUser2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D&sso=ok",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/chapters, consolidando 6 llamadas observadas — estado observado 200. */
  getApiSeriesChaptersBySerie2({ page = "1", direction = "desc", type = "comic", serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { page?: string; direction?: string; type?: string; serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesChaptersBySerie2Response> {
  return this.request<GetApiSeriesChaptersBySerie2Response>("GET", `/api/series/${encodeURIComponent(String(serie))}/chapters`, SHAPE_GetApiSeriesChaptersBySerie2Response, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme={%22theme%22:%22dark%22,%22bg%22:%22basalt%22,%22primary%22:%22bronze%22}&forceSetReaderSettings={%22width%22:840,%22textWidth%22:680,%22brightness%22:100,%22gap%22:0,%22textSize%22:17,%22letterSpacing%22:0,%22progressRail%22:true,%22barTap%22:%22single%22}&sso=ok",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://media.ikigaimangas.cloud/posts/misc/btn_close-1.jpg, consolidando 16 llamadas observadas — estado observado 0. */
  getPostsMiscBtnClose1Jpg({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "https://media.ikigaimangas.cloud/posts/misc/btn_close-1.jpg", null, {
    headers: {
      "sec-ch-ua-platform": "\"Android\"",
      "Referer": "https://zonaolympus.unlimitedcalculators.com/",
      "User-Agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/status, consolidando 6 llamadas observadas — estado observado 200. */
  getApiSeriesStatusBySerie2({ serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesStatusBySerie2Response> {
  return this.request<GetApiSeriesStatusBySerie2Response>("GET", `/api/series/${encodeURIComponent(String(serie))}/status`, SHAPE_GetApiSeriesStatusBySerie2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/series/like, consolidando 2 llamadas observadas — estado observado 200. */
  postApiSeriesLike({ id = 1772, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesLikeResponse> {
  return this.request<PostApiSeriesLikeResponse>("POST", "/api/series/like", SHAPE_PostApiSeriesLikeResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark, consolidando 2 llamadas observadas — estado observado 200. */
  postApiSeriesBookmark({ id = 1772, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesBookmarkResponse> {
  return this.request<PostApiSeriesBookmarkResponse>("POST", "/api/series/bookmark", SHAPE_PostApiSeriesBookmarkResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/perfil — estado observado 200. */
  getPerfil2({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "/perfil", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/user/{user}, consolidando 6 llamadas observadas — estado observado 200. */
  getApiUserByUser2({ page = "1", user = "bookmarks", signal }: { page?: string; user?: string; signal?: AbortSignal } = {}): Promise<GetApiUserByUser2Response> {
  return this.request<GetApiUserByUser2Response>("GET", `/api/user/${encodeURIComponent(String(user))}`, SHAPE_GetApiUserByUser2Response, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/perfil",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/series/unlike, consolidando 2 llamadas observadas — estado observado 200. */
  postApiSeriesUnlike({ id = 1429, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesUnlikeResponse> {
  return this.request<PostApiSeriesUnlikeResponse>("POST", "/api/series/unlike", SHAPE_PostApiSeriesUnlikeResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark/remove, consolidando 2 llamadas observadas — estado observado 200. */
  postApiSeriesBookmarkRemove({ id = 1429, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesBookmarkRemoveResponse> {
  return this.request<PostApiSeriesBookmarkRemoveResponse>("POST", "/api/series/bookmark/remove", SHAPE_PostApiSeriesBookmarkRemoveResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/perfil/{perfil} — estado observado 200. */
  getPerfilByPerfil({ perfil = "historial-comic", signal }: { perfil?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", `/perfil/${encodeURIComponent(String(perfil))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/series, consolidando 2 llamadas observadas — estado observado 200. */
  getSeries({ genero = null, signal }: { genero?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "/series", null, {
    query: { "genero": genero == null ? null : String(genero) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/genres-statuses, consolidando 2 llamadas observadas — estado observado 200. */
  getApiGenresStatuses({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiGenresStatusesResponse> {
  return this.request<GetApiGenresStatusesResponse>("GET", "/api/genres-statuses", SHAPE_GetApiGenresStatusesResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/series/list, consolidando 2 llamadas observadas — estado observado 200. */
  getApiSeriesList({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiSeriesListResponse> {
  return this.request<GetApiSeriesListResponse>("GET", "/api/series/list", SHAPE_GetApiSeriesListResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/series, consolidando 24 llamadas observadas — estado observado 200. */
  getApiSeries({ page = "31", direction = "asc", type = "comic", genres = null, signal }: { page?: string; direction?: string; type?: string; genres?: string | null; signal?: AbortSignal } = {}): Promise<GetApiSeriesResponse> {
  return this.request<GetApiSeriesResponse>("GET", "/api/series", SHAPE_GetApiSeriesResponse, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type), "genres": genres == null ? null : String(genres) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp — estado observado 404. */
  getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId({ imgId = "480", signal }: { imgId?: string; signal?: AbortSignal } = {}): Promise<GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse> {
  return this.request<GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse>("GET", `/img/${encodeURIComponent(String(imgId))}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp`, SHAPE_GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse, {
    headers: {
      "accept": "image/jxl,image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series?tipo=novela",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "image",
      "sec-fetch-mode": "no-cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/capitulos, consolidando 6 llamadas observadas — estado observado 200. */
  getCapitulos({ page = null, signal }: { page?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "/capitulos", null, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series?tipo=novela",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/new-chapters, consolidando 2 llamadas observadas — estado observado 200. */
  getApiNewChapters({ page = "2", signal }: { page?: string; signal?: AbortSignal } = {}): Promise<GetApiNewChaptersResponse> {
  return this.request<GetApiNewChaptersResponse>("GET", "/api/new-chapters", SHAPE_GetApiNewChaptersResponse, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=2",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/series/{serie}/capitulo/{capitulo_id}, consolidando 3 llamadas observadas — estado observado 200. */
  getSeriesCapituloBySerie({ serie = "comic-guerrero-cyberpunk", capituloId = "15", signal }: { serie?: string; capituloId?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", `/series/${encodeURIComponent(String(serie))}/capitulo/${encodeURIComponent(String(capituloId))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=3",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/views/track, consolidando 2 llamadas observadas — estado observado 204. */
  postApiViewsTrack({ type = "comic", chapterId = 137126, signal }: { type?: string; chapterId?: number; signal?: AbortSignal } = {}): Promise<null> {
  return this.request<null>("POST", "/api/views/track", null, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk/capitulo/15",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "type": type, "chapterId": chapterId }),
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/chapters/read, consolidando 3 llamadas observadas — estado observado 200. */
  postApiChaptersRead({ chapterId = 137126, type = "comic", signal }: { chapterId?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiChaptersReadResponse> {
  return this.request<PostApiChaptersReadResponse>("POST", "/api/chapters/read", SHAPE_PostApiChaptersReadResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk/capitulo/15",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "chapter_id": chapterId, "type": type }),
    signal,
  });
  }

  /** GET https://static.crowment.com/halloween.json, consolidando 3 llamadas observadas — estado observado 200. */
  getHalloweenJson({ signal }: { signal?: AbortSignal } = {}): Promise<GetHalloweenJsonResponse> {
  return this.request<GetHalloweenJsonResponse>("GET", "https://static.crowment.com/halloween.json", SHAPE_GetHalloweenJsonResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://static.crowment.com/locales/{locale}/es.json, consolidando 3 llamadas observadas — estado observado 200. */
  getLocalesEsJsonByLocale({ locale = "comment-widget", signal }: { locale?: string; signal?: AbortSignal } = {}): Promise<GetLocalesEsJsonByLocaleResponse> {
  return this.request<GetLocalesEsJsonByLocaleResponse>("GET", `https://static.crowment.com/locales/${encodeURIComponent(String(locale))}/es.json`, SHAPE_GetLocalesEsJsonByLocaleResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://api.crowment.com/api/apps/detail, consolidando 3 llamadas observadas — estado observado 200. */
  getApiAppsDetail({ appKey = "6bbfd1adfec744754de8067b3e2efb69", signal }: { appKey?: string; signal?: AbortSignal } = {}): Promise<GetApiAppsDetailResponse> {
  return this.request<GetApiAppsDetailResponse>("GET", "https://api.crowment.com/api/apps/detail", SHAPE_GetApiAppsDetailResponse, {
    query: { "app_key": appKey == null ? null : String(appKey) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://api.crowment.com/api/comments/{comment}, consolidando 6 llamadas observadas — estado observado 200. */
  getApiCommentsByComment({ pageId = "comic-1789-137126", appKey = "6bbfd1adfec744754de8067b3e2efb69", page = null, sort = null, comment = "mentionable-users", signal }: { pageId?: string; appKey?: string; page?: string | null; sort?: string | null; comment?: string; signal?: AbortSignal } = {}): Promise<GetApiCommentsByCommentResponse> {
  return this.request<GetApiCommentsByCommentResponse>("GET", `https://api.crowment.com/api/comments/${encodeURIComponent(String(comment))}`, SHAPE_GetApiCommentsByCommentResponse, {
    query: { "page_id": pageId == null ? null : String(pageId), "app_key": appKey == null ? null : String(appKey), "page": page == null ? null : String(page), "sort": sort == null ? null : String(sort) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://api.crowment.com/api/pages/reactions, consolidando 2 llamadas observadas — estado observado 200. */
  getApiPagesReactions({ pageId = "comic-1789-137121", appKey = "6bbfd1adfec744754de8067b3e2efb69", signal }: { pageId?: string; appKey?: string; signal?: AbortSignal } = {}): Promise<GetApiPagesReactionsResponse> {
  return this.request<GetApiPagesReactionsResponse>("GET", "https://api.crowment.com/api/pages/reactions", SHAPE_GetApiPagesReactionsResponse, {
    query: { "page_id": pageId == null ? null : String(pageId), "app_key": appKey == null ? null : String(appKey) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-crow-visitor": "728a14ec-f678-4068-9b4e-e0072c8843d8",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/ — estado observado 200. */
  get2({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "/", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=3",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** POST https://zonaolympus.unlimitedcalculators.com/api/sso/code — estado observado 200. */
  postApiSsoCode2({ signal }: { signal?: AbortSignal } = {}): Promise<PostApiSsoCode2Response> {
  return this.request<PostApiSsoCode2Response>("POST", "/api/sso/code", SHAPE_PostApiSsoCode2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://zonaolympus.unlimitedcalculators.com/api/last-chapters — estado observado 200. */
  getApiLastChapters2({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiLastChapters2Response> {
  return this.request<GetApiLastChapters2Response>("GET", "/api/last-chapters", SHAPE_GetApiLastChapters2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

  /** GET https://olympusxyz.com/api/sso/consume — estado observado 302. */
  getApiSsoConsume2({ code = "e860fcd8-2b27-4b4e-a810-3cfbaf32e45e", to = "/?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D", signal }: { code?: string; to?: string; signal?: AbortSignal } = {}): Promise<string> {
  return this.request<string>("GET", "https://olympusxyz.com/api/sso/consume", null, {
    query: { "code": code == null ? null : String(code), "to": to == null ? null : String(to) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
  }

}

/** Crea un cliente con configuración propia y TODAS las operaciones como métodos. */
export function createApiClient(opts: ApiClientOptions): ApiClient {
  return new ApiClient(opts);
}

export let BASE_URL: string = "https://zonaolympus.unlimitedcalculators.com";

/**
 * @deprecated Configuración global mantenida por compatibilidad: las
 * funciones exportadas usan un cliente que relee BASE_URL en cada
 * llamada (setBaseUrl surte efecto inmediato). Para varios clientes,
 * tests en paralelo o configuración inmutable usa createApiClient().
 */
export function setBaseUrl(url: string): void {
  const u = new URL(url);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`Protocolo no permitido: ${u.protocol}`);
  BASE_URL = u.toString().replace(/\/$/, "");
}

// El cliente por defecto se resuelve EN CADA LLAMADA: setBaseUrl() y
// setConfirmWrites() siguen funcionando para las funciones exportadas
// (no se congelan al importar).
let cachedDefault: ApiClient | null = null;
let cachedDefaultUrl: string | null = null;
export let CONFIRM_WRITES = false;

/** Activa/desactiva las escrituras para las funciones exportadas (mismo mecanismo que setBaseUrl). */
export function setConfirmWrites(on: boolean): void {
  CONFIRM_WRITES = on === true;
}

function defaultClient(): ApiClient {
  if (!cachedDefault || cachedDefaultUrl !== BASE_URL || cachedDefault.confirmWrites !== CONFIRM_WRITES) {
    cachedDefault = createApiClient({ baseUrl: BASE_URL, confirmWrites: CONFIRM_WRITES });
    cachedDefaultUrl = BASE_URL;
  }
  return cachedDefault;
}

/* Esquemas runtime (validación) y tipos derivados de ellos. */
/** Esquema mergeado de POST https://olympusxyz.com/api/login (todas las variantes capturadas). */
export const SHAPE_PostApiLoginResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://olympusxyz.com/api/login. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiLoginResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://olympusxyz.com/api/user (todas las variantes capturadas). */
export const SHAPE_GetApiUserResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://olympusxyz.com/api/user. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiUserResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://olympusxyz.com/api/user/{user} (todas las variantes capturadas). */
export const SHAPE_GetApiUserByUserResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://olympusxyz.com/api/user/{user}. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiUserByUserResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://olympusxyz.com/api/last-chapters (todas las variantes capturadas). */
export const SHAPE_GetApiLastChaptersResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://olympusxyz.com/api/last-chapters. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiLastChaptersResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://olympusxyz.com/api/series/{serie}/chapters (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesChaptersBySerieResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://olympusxyz.com/api/series/{serie}/chapters. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesChaptersBySerieResponse = Record<string, unknown>;

/** Esquema mergeado de POST https://olympusxyz.com/api/sso/code (todas las variantes capturadas). */
export const SHAPE_PostApiSsoCodeResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://olympusxyz.com/api/sso/code. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSsoCodeResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://olympusxyz.com/api/series/{serie}/status (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesStatusBySerieResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://olympusxyz.com/api/series/{serie}/status. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesStatusBySerieResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/user (todas las variantes capturadas). */
export const SHAPE_GetApiUser2Response: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/user. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiUser2Response = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/chapters (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesChaptersBySerie2Response: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/chapters. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesChaptersBySerie2Response = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/status (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesStatusBySerie2Response: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/status. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesStatusBySerie2Response = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/series/like (todas las variantes capturadas). */
export const SHAPE_PostApiSeriesLikeResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/series/like. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSeriesLikeResponse = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark (todas las variantes capturadas). */
export const SHAPE_PostApiSeriesBookmarkResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSeriesBookmarkResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/user/{user} (todas las variantes capturadas). */
export const SHAPE_GetApiUserByUser2Response: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/user/{user}. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiUserByUser2Response = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/series/unlike (todas las variantes capturadas). */
export const SHAPE_PostApiSeriesUnlikeResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/series/unlike. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSeriesUnlikeResponse = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark/remove (todas las variantes capturadas). */
export const SHAPE_PostApiSeriesBookmarkRemoveResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark/remove. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSeriesBookmarkRemoveResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/genres-statuses (todas las variantes capturadas). */
export const SHAPE_GetApiGenresStatusesResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/genres-statuses. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiGenresStatusesResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/series/list (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesListResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/series/list. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesListResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/series (todas las variantes capturadas). */
export const SHAPE_GetApiSeriesResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/series. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiSeriesResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp (todas las variantes capturadas). */
export const SHAPE_GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp. Campos opcionales: no aparecían en todas las capturas. */
export type GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/new-chapters (todas las variantes capturadas). */
export const SHAPE_GetApiNewChaptersResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/new-chapters. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiNewChaptersResponse = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/chapters/read (todas las variantes capturadas). */
export const SHAPE_PostApiChaptersReadResponse: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/chapters/read. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiChaptersReadResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://static.crowment.com/halloween.json (todas las variantes capturadas). */
export const SHAPE_GetHalloweenJsonResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://static.crowment.com/halloween.json. Campos opcionales: no aparecían en todas las capturas. */
export type GetHalloweenJsonResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://static.crowment.com/locales/{locale}/es.json (todas las variantes capturadas). */
export const SHAPE_GetLocalesEsJsonByLocaleResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://static.crowment.com/locales/{locale}/es.json. Campos opcionales: no aparecían en todas las capturas. */
export type GetLocalesEsJsonByLocaleResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://api.crowment.com/api/apps/detail (todas las variantes capturadas). */
export const SHAPE_GetApiAppsDetailResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://api.crowment.com/api/apps/detail. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiAppsDetailResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://api.crowment.com/api/comments/{comment} (todas las variantes capturadas). */
export const SHAPE_GetApiCommentsByCommentResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://api.crowment.com/api/comments/{comment}. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiCommentsByCommentResponse = Record<string, unknown>;

/** Esquema mergeado de GET https://api.crowment.com/api/pages/reactions (todas las variantes capturadas). */
export const SHAPE_GetApiPagesReactionsResponse: Shape = {"__empty_object":true};

/** Respuesta de GET https://api.crowment.com/api/pages/reactions. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiPagesReactionsResponse = Record<string, unknown>;

/** Esquema mergeado de POST https://zonaolympus.unlimitedcalculators.com/api/sso/code (todas las variantes capturadas). */
export const SHAPE_PostApiSsoCode2Response: Shape = {"__empty_object":true};

/** Respuesta de POST https://zonaolympus.unlimitedcalculators.com/api/sso/code. Campos opcionales: no aparecían en todas las capturas. */
export type PostApiSsoCode2Response = Record<string, unknown>;

/** Esquema mergeado de GET https://zonaolympus.unlimitedcalculators.com/api/last-chapters (todas las variantes capturadas). */
export const SHAPE_GetApiLastChapters2Response: Shape = {"__empty_object":true};

/** Respuesta de GET https://zonaolympus.unlimitedcalculators.com/api/last-chapters. Campos opcionales: no aparecían en todas las capturas. */
export type GetApiLastChapters2Response = Record<string, unknown>;

/** GET https://olympusxyz.com/, consolidando 3 llamadas observadas — estado observado 200. */
export async function get({ forceSetTheme = null, forceSetReaderSettings = null, sso = null, signal }: { forceSetTheme?: string | null; forceSetReaderSettings?: string | null; sso?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "https://olympusxyz.com/", null, {
    query: { "forceSetTheme": forceSetTheme == null ? null : String(forceSetTheme), "forceSetReaderSettings": forceSetReaderSettings == null ? null : String(forceSetReaderSettings), "sso": sso == null ? null : String(sso) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "cache-control": "max-age=0",
      "priority": "u=0, i",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://up.swordflake.com/api/event, consolidando 42 llamadas observadas — estado observado 202. */
export async function postApiEvent({ n = "pageview", v = 37, u = "https://olympusxyz.com/", d = "olympus", r = null, signal }: { n?: string; v?: number; u?: string; d?: string; r?: null; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("POST", "https://up.swordflake.com/api/event", null, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "text/plain",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "n": n, "v": v, "u": u, "d": d, "r": r }),
    signal,
  });
}

/** GET https://challenges.cloudflare.com/cdn-cgi/{cdn_cgi}/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal — estado observado 200. */
export async function getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi({ lang = "auto", cdnCgi = "challenge-platform", signal }: { lang?: string; cdnCgi?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", `https://challenges.cloudflare.com/cdn-cgi/${encodeURIComponent(String(cdnCgi))}/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal`, null, {
    query: { "lang": lang == null ? null : String(lang) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "iframe",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "sec-fetch-storage-access": "active",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://olympusxyz.com/api/login — estado observado 200. */
export async function postApiLogin({ email = "maradaitzenn@gmail.com", password = "Di.CC2B5upePe5n", remember = false, turnstileToken = "XXXX.DUMMY.TOKEN.XXXX", signal }: { email?: string; password?: string; remember?: boolean; turnstileToken?: string; signal?: AbortSignal } = {}): Promise<PostApiLoginResponse> {
  return defaultClient().request<PostApiLoginResponse>("POST", "https://olympusxyz.com/api/login", SHAPE_PostApiLoginResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "email": email, "password": password, "remember": remember, "turnstile_token": turnstileToken }),
    signal,
  });
}

/** GET https://olympusxyz.com/api/user, consolidando 8 llamadas observadas — estado observado 200. */
export async function getApiUser({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiUserResponse> {
  return defaultClient().request<GetApiUserResponse>("GET", "https://olympusxyz.com/api/user", SHAPE_GetApiUserResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/api/user/{user}, consolidando 12 llamadas observadas — estado observado 200. */
export async function getApiUserByUser({ page = null, user = "comic-chapters", signal }: { page?: string | null; user?: string; signal?: AbortSignal } = {}): Promise<GetApiUserByUserResponse> {
  return defaultClient().request<GetApiUserByUserResponse>("GET", `https://olympusxyz.com/api/user/${encodeURIComponent(String(user))}`, SHAPE_GetApiUserByUserResponse, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/api/last-chapters, consolidando 3 llamadas observadas — estado observado 200. */
export async function getApiLastChapters({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiLastChaptersResponse> {
  return defaultClient().request<GetApiLastChaptersResponse>("GET", "https://olympusxyz.com/api/last-chapters", SHAPE_GetApiLastChaptersResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/perfil, consolidando 2 llamadas observadas — estado observado 200. */
export async function getPerfil({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "https://olympusxyz.com/perfil", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/series/{serie}, consolidando 2 llamadas observadas — estado observado 200. */
export async function getSeriesBySerie({ serie = "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", `https://olympusxyz.com/series/${encodeURIComponent(String(serie))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/perfil",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/api/series/{serie}/chapters, consolidando 3 llamadas observadas — estado observado 200. */
export async function getApiSeriesChaptersBySerie({ page = "1", direction = "desc", type = "comic", serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { page?: string; direction?: string; type?: string; serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesChaptersBySerieResponse> {
  return defaultClient().request<GetApiSeriesChaptersBySerieResponse>("GET", `https://olympusxyz.com/api/series/${encodeURIComponent(String(serie))}/chapters`, SHAPE_GetApiSeriesChaptersBySerieResponse, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://olympusxyz.com/api/sso/code, consolidando 2 llamadas observadas — estado observado 200. */
export async function postApiSsoCode({ signal }: { signal?: AbortSignal } = {}): Promise<PostApiSsoCodeResponse> {
  return defaultClient().request<PostApiSsoCodeResponse>("POST", "https://olympusxyz.com/api/sso/code", SHAPE_PostApiSsoCodeResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://olympusxyz.com",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/sso/consume, consolidando 2 llamadas observadas — estado observado 302. */
export async function getApiSsoConsume({ code = "45c9d15b-208a-42b3-bfaf-c4e6435124c7", to = "/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D", signal }: { code?: string; to?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "/api/sso/consume", null, {
    query: { "code": code == null ? null : String(code), "to": to == null ? null : String(to) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/api/series/{serie}/status, consolidando 3 llamadas observadas — estado observado 200. */
export async function getApiSeriesStatusBySerie({ serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesStatusBySerieResponse> {
  return defaultClient().request<GetApiSeriesStatusBySerieResponse>("GET", `https://olympusxyz.com/api/series/${encodeURIComponent(String(serie))}/status`, SHAPE_GetApiSeriesStatusBySerieResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/series/{serie}, consolidando 7 llamadas observadas — estado observado 200. */
export async function getSeriesBySerie2({ forceSetTheme = "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings = "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso = "ok", serie = "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { forceSetTheme?: string; forceSetReaderSettings?: string; sso?: string; serie?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", `/series/${encodeURIComponent(String(serie))}`, null, {
    query: { "forceSetTheme": forceSetTheme == null ? null : String(forceSetTheme), "forceSetReaderSettings": forceSetReaderSettings == null ? null : String(forceSetReaderSettings), "sso": sso == null ? null : String(sso) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://olympusxyz.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/user, consolidando 23 llamadas observadas — estado observado 200. */
export async function getApiUser2({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiUser2Response> {
  return defaultClient().request<GetApiUser2Response>("GET", "/api/user", SHAPE_GetApiUser2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D&sso=ok",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/chapters, consolidando 6 llamadas observadas — estado observado 200. */
export async function getApiSeriesChaptersBySerie2({ page = "1", direction = "desc", type = "comic", serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { page?: string; direction?: string; type?: string; serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesChaptersBySerie2Response> {
  return defaultClient().request<GetApiSeriesChaptersBySerie2Response>("GET", `/api/series/${encodeURIComponent(String(serie))}/chapters`, SHAPE_GetApiSeriesChaptersBySerie2Response, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme={%22theme%22:%22dark%22,%22bg%22:%22basalt%22,%22primary%22:%22bronze%22}&forceSetReaderSettings={%22width%22:840,%22textWidth%22:680,%22brightness%22:100,%22gap%22:0,%22textSize%22:17,%22letterSpacing%22:0,%22progressRail%22:true,%22barTap%22:%22single%22}&sso=ok",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://media.ikigaimangas.cloud/posts/misc/btn_close-1.jpg, consolidando 16 llamadas observadas — estado observado 0. */
export async function getPostsMiscBtnClose1Jpg({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "https://media.ikigaimangas.cloud/posts/misc/btn_close-1.jpg", null, {
    headers: {
      "sec-ch-ua-platform": "\"Android\"",
      "Referer": "https://zonaolympus.unlimitedcalculators.com/",
      "User-Agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/series/{serie}/status, consolidando 6 llamadas observadas — estado observado 200. */
export async function getApiSeriesStatusBySerie2({ serie = "las-conspiraciones-del-mercenario-regresado-20261221-080456051", signal }: { serie?: string; signal?: AbortSignal } = {}): Promise<GetApiSeriesStatusBySerie2Response> {
  return defaultClient().request<GetApiSeriesStatusBySerie2Response>("GET", `/api/series/${encodeURIComponent(String(serie))}/status`, SHAPE_GetApiSeriesStatusBySerie2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/series/like, consolidando 2 llamadas observadas — estado observado 200. */
export async function postApiSeriesLike({ id = 1772, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesLikeResponse> {
  return defaultClient().request<PostApiSeriesLikeResponse>("POST", "/api/series/like", SHAPE_PostApiSeriesLikeResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark, consolidando 2 llamadas observadas — estado observado 200. */
export async function postApiSeriesBookmark({ id = 1772, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesBookmarkResponse> {
  return defaultClient().request<PostApiSeriesBookmarkResponse>("POST", "/api/series/bookmark", SHAPE_PostApiSeriesBookmarkResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/perfil — estado observado 200. */
export async function getPerfil2({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "/perfil", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/user/{user}, consolidando 6 llamadas observadas — estado observado 200. */
export async function getApiUserByUser2({ page = "1", user = "bookmarks", signal }: { page?: string; user?: string; signal?: AbortSignal } = {}): Promise<GetApiUserByUser2Response> {
  return defaultClient().request<GetApiUserByUser2Response>("GET", `/api/user/${encodeURIComponent(String(user))}`, SHAPE_GetApiUserByUser2Response, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/perfil",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/series/unlike, consolidando 2 llamadas observadas — estado observado 200. */
export async function postApiSeriesUnlike({ id = 1429, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesUnlikeResponse> {
  return defaultClient().request<PostApiSeriesUnlikeResponse>("POST", "/api/series/unlike", SHAPE_PostApiSeriesUnlikeResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark/remove, consolidando 2 llamadas observadas — estado observado 200. */
export async function postApiSeriesBookmarkRemove({ id = 1429, type = "comic", signal }: { id?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiSeriesBookmarkRemoveResponse> {
  return defaultClient().request<PostApiSeriesBookmarkRemoveResponse>("POST", "/api/series/bookmark/remove", SHAPE_PostApiSeriesBookmarkRemoveResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "id": id, "type": type }),
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/perfil/{perfil} — estado observado 200. */
export async function getPerfilByPerfil({ perfil = "historial-comic", signal }: { perfil?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", `/perfil/${encodeURIComponent(String(perfil))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/series, consolidando 2 llamadas observadas — estado observado 200. */
export async function getSeries({ genero = null, signal }: { genero?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "/series", null, {
    query: { "genero": genero == null ? null : String(genero) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/genres-statuses, consolidando 2 llamadas observadas — estado observado 200. */
export async function getApiGenresStatuses({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiGenresStatusesResponse> {
  return defaultClient().request<GetApiGenresStatusesResponse>("GET", "/api/genres-statuses", SHAPE_GetApiGenresStatusesResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/series/list, consolidando 2 llamadas observadas — estado observado 200. */
export async function getApiSeriesList({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiSeriesListResponse> {
  return defaultClient().request<GetApiSeriesListResponse>("GET", "/api/series/list", SHAPE_GetApiSeriesListResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/series, consolidando 24 llamadas observadas — estado observado 200. */
export async function getApiSeries({ page = "31", direction = "asc", type = "comic", genres = null, signal }: { page?: string; direction?: string; type?: string; genres?: string | null; signal?: AbortSignal } = {}): Promise<GetApiSeriesResponse> {
  return defaultClient().request<GetApiSeriesResponse>("GET", "/api/series", SHAPE_GetApiSeriesResponse, {
    query: { "page": page == null ? null : String(page), "direction": direction == null ? null : String(direction), "type": type == null ? null : String(type), "genres": genres == null ? null : String(genres) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp — estado observado 404. */
export async function getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId({ imgId = "480", signal }: { imgId?: string; signal?: AbortSignal } = {}): Promise<GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse> {
  return defaultClient().request<GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse>("GET", `/img/${encodeURIComponent(String(imgId))}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp`, SHAPE_GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse, {
    headers: {
      "accept": "image/jxl,image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series?tipo=novela",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "image",
      "sec-fetch-mode": "no-cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/capitulos, consolidando 6 llamadas observadas — estado observado 200. */
export async function getCapitulos({ page = null, signal }: { page?: string | null; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "/capitulos", null, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series?tipo=novela",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/new-chapters, consolidando 2 llamadas observadas — estado observado 200. */
export async function getApiNewChapters({ page = "2", signal }: { page?: string; signal?: AbortSignal } = {}): Promise<GetApiNewChaptersResponse> {
  return defaultClient().request<GetApiNewChaptersResponse>("GET", "/api/new-chapters", SHAPE_GetApiNewChaptersResponse, {
    query: { "page": page == null ? null : String(page) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=2",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/series/{serie}/capitulo/{capitulo_id}, consolidando 3 llamadas observadas — estado observado 200. */
export async function getSeriesCapituloBySerie({ serie = "comic-guerrero-cyberpunk", capituloId = "15", signal }: { serie?: string; capituloId?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", `/series/${encodeURIComponent(String(serie))}/capitulo/${encodeURIComponent(String(capituloId))}`, null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=3",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/views/track, consolidando 2 llamadas observadas — estado observado 204. */
export async function postApiViewsTrack({ type = "comic", chapterId = 137126, signal }: { type?: string; chapterId?: number; signal?: AbortSignal } = {}): Promise<null> {
  return defaultClient().request<null>("POST", "/api/views/track", null, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk/capitulo/15",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "type": type, "chapterId": chapterId }),
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/chapters/read, consolidando 3 llamadas observadas — estado observado 200. */
export async function postApiChaptersRead({ chapterId = 137126, type = "comic", signal }: { chapterId?: number; type?: string; signal?: AbortSignal } = {}): Promise<PostApiChaptersReadResponse> {
  return defaultClient().request<PostApiChaptersReadResponse>("POST", "/api/chapters/read", SHAPE_PostApiChaptersReadResponse, {
    headers: {
      "accept": "application/json",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "content-type": "application/json",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk/capitulo/15",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    body: JSON.stringify({ "chapter_id": chapterId, "type": type }),
    signal,
  });
}

/** GET https://static.crowment.com/halloween.json, consolidando 3 llamadas observadas — estado observado 200. */
export async function getHalloweenJson({ signal }: { signal?: AbortSignal } = {}): Promise<GetHalloweenJsonResponse> {
  return defaultClient().request<GetHalloweenJsonResponse>("GET", "https://static.crowment.com/halloween.json", SHAPE_GetHalloweenJsonResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://static.crowment.com/locales/{locale}/es.json, consolidando 3 llamadas observadas — estado observado 200. */
export async function getLocalesEsJsonByLocale({ locale = "comment-widget", signal }: { locale?: string; signal?: AbortSignal } = {}): Promise<GetLocalesEsJsonByLocaleResponse> {
  return defaultClient().request<GetLocalesEsJsonByLocaleResponse>("GET", `https://static.crowment.com/locales/${encodeURIComponent(String(locale))}/es.json`, SHAPE_GetLocalesEsJsonByLocaleResponse, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://api.crowment.com/api/apps/detail, consolidando 3 llamadas observadas — estado observado 200. */
export async function getApiAppsDetail({ appKey = "6bbfd1adfec744754de8067b3e2efb69", signal }: { appKey?: string; signal?: AbortSignal } = {}): Promise<GetApiAppsDetailResponse> {
  return defaultClient().request<GetApiAppsDetailResponse>("GET", "https://api.crowment.com/api/apps/detail", SHAPE_GetApiAppsDetailResponse, {
    query: { "app_key": appKey == null ? null : String(appKey) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://api.crowment.com/api/comments/{comment}, consolidando 6 llamadas observadas — estado observado 200. */
export async function getApiCommentsByComment({ pageId = "comic-1789-137126", appKey = "6bbfd1adfec744754de8067b3e2efb69", page = null, sort = null, comment = "mentionable-users", signal }: { pageId?: string; appKey?: string; page?: string | null; sort?: string | null; comment?: string; signal?: AbortSignal } = {}): Promise<GetApiCommentsByCommentResponse> {
  return defaultClient().request<GetApiCommentsByCommentResponse>("GET", `https://api.crowment.com/api/comments/${encodeURIComponent(String(comment))}`, SHAPE_GetApiCommentsByCommentResponse, {
    query: { "page_id": pageId == null ? null : String(pageId), "app_key": appKey == null ? null : String(appKey), "page": page == null ? null : String(page), "sort": sort == null ? null : String(sort) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://api.crowment.com/api/pages/reactions, consolidando 2 llamadas observadas — estado observado 200. */
export async function getApiPagesReactions({ pageId = "comic-1789-137121", appKey = "6bbfd1adfec744754de8067b3e2efb69", signal }: { pageId?: string; appKey?: string; signal?: AbortSignal } = {}): Promise<GetApiPagesReactionsResponse> {
  return defaultClient().request<GetApiPagesReactionsResponse>("GET", "https://api.crowment.com/api/pages/reactions", SHAPE_GetApiPagesReactionsResponse, {
    query: { "page_id": pageId == null ? null : String(pageId), "app_key": appKey == null ? null : String(appKey) },
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "cross-site",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-crow-visitor": "728a14ec-f678-4068-9b4e-e0072c8843d8",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/ — estado observado 200. */
export async function get2({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "/", null, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/capitulos?page=3",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "same-origin",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** POST https://zonaolympus.unlimitedcalculators.com/api/sso/code — estado observado 200. */
export async function postApiSsoCode2({ signal }: { signal?: AbortSignal } = {}): Promise<PostApiSsoCode2Response> {
  return defaultClient().request<PostApiSsoCode2Response>("POST", "/api/sso/code", SHAPE_PostApiSsoCode2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "origin": "https://zonaolympus.unlimitedcalculators.com",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://zonaolympus.unlimitedcalculators.com/api/last-chapters — estado observado 200. */
export async function getApiLastChapters2({ signal }: { signal?: AbortSignal } = {}): Promise<GetApiLastChapters2Response> {
  return defaultClient().request<GetApiLastChapters2Response>("GET", "/api/last-chapters", SHAPE_GetApiLastChapters2Response, {
    headers: {
      "accept": "*/*",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=1, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}

/** GET https://olympusxyz.com/api/sso/consume — estado observado 302. */
export async function getApiSsoConsume2({ code = "e860fcd8-2b27-4b4e-a810-3cfbaf32e45e", to = "/?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D", signal }: { code?: string; to?: string; signal?: AbortSignal } = {}): Promise<string> {
  return defaultClient().request<string>("GET", "https://olympusxyz.com/api/sso/consume", null, {
    query: { "code": code == null ? null : String(code), "to": to == null ? null : String(to) },
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/jxl,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
      "accept-language": "es-MX,es;q=0.9,en-MX;q=0.8,en-US;q=0.7,en;q=0.6",
      "priority": "u=0, i",
      "referer": "https://zonaolympus.unlimitedcalculators.com/",
      "sec-ch-ua": "\"Android WebView\";v=\"159\", \"Not/A)Brand\";v=\"8\", \"Chromium\";v=\"159\"",
      "sec-ch-ua-mobile": "?1",
      "sec-ch-ua-platform": "\"Android\"",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "cross-site",
      "upgrade-insecure-requests": "1",
      "user-agent": "Mozilla/5.0 (Linux; Android 14; ALT-LX2 Build/HONORALT-L42) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Mobile Safari/537.36",
      "x-requested-with": "dev.lenox.megiddoray",
    } satisfies Record<string, string>,
    signal,
  });
}
```

## demo.ts

```typescript
/**
 * Smoke test del cliente generado.
 *
 * Por defecto SOLO LECTURA: no ejecuta operaciones de escritura (POST/
 * PUT/DELETE/PATCH), para poder lanzarlo contra cualquier entorno sin
 * efectos secundarios.
 *
 *   npm run demo            → corto por defecto (máx. 12 lecturas de
 *                            54); --full recorre todas
 *   npm run demo:write      → incluye escrituras, PIDE CONFIRMACIÓN
 *                            interactiva con el listado y la URL destino;
 *                            usa staging: los POST usan los valores
 *                            observados en el tráfico y pueden mutar datos
 *                            reales o disparar reportes/métricas.
 *   --yes                   → omite la confirmación; SOLO con
 *                            RAE_CONFIRM_WRITES=1 (staging/CI)
 */
import process from "node:process";
import {
  ApiError,
  ApiParseError,
  ApiTimeoutError,
  ApiValidationError,
  setBaseUrl,
  setConfirmWrites,
  get, postApiEvent, getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi, postApiLogin, getApiUser, getApiUserByUser, getApiLastChapters, getPerfil, getSeriesBySerie, getApiSeriesChaptersBySerie, postApiSsoCode, getApiSsoConsume, getApiSeriesStatusBySerie, getSeriesBySerie2, getApiUser2, getApiSeriesChaptersBySerie2, getPostsMiscBtnClose1Jpg, getApiSeriesStatusBySerie2, postApiSeriesLike, postApiSeriesBookmark, getPerfil2, getApiUserByUser2, postApiSeriesUnlike, postApiSeriesBookmarkRemove, getPerfilByPerfil, getSeries, getApiGenresStatuses, getApiSeriesList, getApiSeries, getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId, getCapitulos, getApiNewChapters, getSeriesCapituloBySerie, postApiViewsTrack, postApiChaptersRead, getHalloweenJson, getLocalesEsJsonByLocale, getApiAppsDetail, getApiCommentsByComment, getApiPagesReactions, get2, postApiSsoCode2, getApiLastChapters2, getApiSsoConsume2,
} from "./api_client.js";

const WRITE = process.argv.includes("--write");
// R8: smoke corto por defecto. --full recorre TODAS las 54 lecturas observadas.
const FULL = process.argv.includes("--full");
const MAX_SMOKE = 12; // lecturas del smoke corto (equilibrio cobertura/tráfico)
// --yes solo con confirmación de entorno: evita mutar producción por accidente
const YES = process.argv.includes("--yes") && (process.env.RAE_CONFIRM_WRITES === "1" || process.env.RAE_CONFIRM_WRITES === "true");
if (process.argv.includes("--yes") && !YES) {
  console.error("--yes ignorado: exporta RAE_CONFIRM_WRITES=1 para omitir la confirmación (solo staging/CI).");
}
// RAE_BASE_URL: apunta el smoke test a staging/local sin tocar el código
if (process.env.RAE_BASE_URL) setBaseUrl(process.env.RAE_BASE_URL);
const DESTINO = process.env.RAE_BASE_URL || "https://zonaolympus.unlimitedcalculators.com";
const HOST_BASE: string = "https://zonaolympus.unlimitedcalculators.com"; // host dominante capturado
const dest = (label: string): string => { const i = label.indexOf("http://") >= 0 ? label.indexOf("http://") : label.indexOf("https://"); if (i < 0) return DESTINO; const o = new URL(label.slice(i)).origin; return o === HOST_BASE ? DESTINO : o; };
const ES_PROD = DESTINO === "https://zonaolympus.unlimitedcalculators.com";
const WRITES_TO_PROD = process.env.RAE_WRITES_TO_PRODUCTION === "1" || process.env.RAE_WRITES_TO_PRODUCTION === "true";
const EXTERNAL_OK = process.env.RAE_EXTERNAL_WRITES === "1" || process.env.RAE_EXTERNAL_WRITES === "true";
if (ES_PROD) {
  // R8: sin RAE_BASE_URL el smoke va al host de producción: avisar y no recorrer todo
  console.warn(`⚠ Sin RAE_BASE_URL, el smoke test va a PRODUCCIÓN (${DESTINO}, host dominante de la captura) con ${FULL ? "54" + ' lecturas (full)' : '12 lecturas'}. Apunta a staging con RAE_BASE_URL si no es lo que quieres.`);
  // R9: --write contra producción se BLOQUEA (antes solo avisaba).
  // Escape hatch explícito para quien de verdad lo quiera.
  if (WRITE && !WRITES_TO_PROD) {
    console.error("✖ --write contra PRODUCCIÓN está bloqueado. Las escrituras mutan datos reales.");
    console.error("   Apunta a staging (RAE_BASE_URL) o, si de verdad quieres escribir en producción,");
    console.error("   exporta RAE_WRITES_TO_PRODUCTION=1 para asumirlo explícitamente.");
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const endpoints: Array<{ method: string; label: string; write: boolean; fn: string; invoke: () => Promise<unknown> }> = [
    { method: "GET", label: "GET https://olympusxyz.com/", write: false, fn: "get", invoke: () => get() },
    { method: "POST", label: "POST https://up.swordflake.com/api/event", write: true, fn: "postApiEvent", invoke: () => postApiEvent({ n: "pageview", v: 37, u: "https://olympusxyz.com/", d: "olympus", r: null }) },
    { method: "GET", label: "GET https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal", write: false, fn: "getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi", invoke: () => getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi({ lang: "auto", cdnCgi: "challenge-platform" }) },
    { method: "POST", label: "POST https://olympusxyz.com/api/login", write: true, fn: "postApiLogin", invoke: () => postApiLogin({ email: "maradaitzenn@gmail.com", password: "Di.CC2B5upePe5n", remember: false, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/user", write: false, fn: "getApiUser", invoke: () => getApiUser() },
    { method: "GET", label: "GET https://olympusxyz.com/api/user/comic-chapters", write: false, fn: "getApiUserByUser", invoke: () => getApiUserByUser({ user: "comic-chapters" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/user/novel-chapters", write: false, fn: "getApiUserByUser", invoke: () => getApiUserByUser({ user: "novel-chapters" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/user/bookmarks", write: false, fn: "getApiUserByUser", invoke: () => getApiUserByUser({ user: "bookmarks" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/last-chapters", write: false, fn: "getApiLastChapters", invoke: () => getApiLastChapters() },
    { method: "GET", label: "GET https://olympusxyz.com/perfil", write: false, fn: "getPerfil", invoke: () => getPerfil() },
    { method: "GET", label: "GET https://olympusxyz.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", write: false, fn: "getSeriesBySerie", invoke: () => getSeriesBySerie({ serie: "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://olympusxyz.com/series/comic-oda-de-los-valientes", write: false, fn: "getSeriesBySerie", invoke: () => getSeriesBySerie({ serie: "comic-oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters", write: false, fn: "getApiSeriesChaptersBySerie", invoke: () => getApiSeriesChaptersBySerie({ page: "1", direction: "desc", type: "comic", serie: "las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/oda-de-los-valientes/chapters", write: false, fn: "getApiSeriesChaptersBySerie", invoke: () => getApiSeriesChaptersBySerie({ page: "1", direction: "desc", type: "comic", serie: "oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/dungeon/chapters", write: false, fn: "getApiSeriesChaptersBySerie", invoke: () => getApiSeriesChaptersBySerie({ page: "1", direction: "desc", type: "comic", serie: "dungeon" }) },
    { method: "POST", label: "POST https://olympusxyz.com/api/sso/code", write: true, fn: "postApiSsoCode", invoke: () => postApiSsoCode() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/sso/consume", write: false, fn: "getApiSsoConsume", invoke: () => getApiSsoConsume({ code: "45c9d15b-208a-42b3-bfaf-c4e6435124c7", to: "/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status", write: false, fn: "getApiSeriesStatusBySerie", invoke: () => getApiSeriesStatusBySerie({ serie: "las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/oda-de-los-valientes/status", write: false, fn: "getApiSeriesStatusBySerie", invoke: () => getApiSeriesStatusBySerie({ serie: "oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://olympusxyz.com/api/series/dungeon/status", write: false, fn: "getApiSeriesStatusBySerie", invoke: () => getApiSeriesStatusBySerie({ serie: "dungeon" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051", write: false, fn: "getSeriesBySerie2", invoke: () => getSeriesBySerie2({ forceSetTheme: "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings: "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso: "ok", serie: "comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-oda-de-los-valientes", write: false, fn: "getSeriesBySerie2", invoke: () => getSeriesBySerie2({ forceSetTheme: "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings: "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso: "ok", serie: "comic-oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-dungeon", write: false, fn: "getSeriesBySerie2", invoke: () => getSeriesBySerie2({ forceSetTheme: "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings: "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso: "ok", serie: "comic-dungeon" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk", write: false, fn: "getSeriesBySerie2", invoke: () => getSeriesBySerie2({ forceSetTheme: "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings: "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso: "ok", serie: "comic-guerrero-cyberpunk" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-la-reg10-05-2025del-caza-dragones", write: false, fn: "getSeriesBySerie2", invoke: () => getSeriesBySerie2({ forceSetTheme: "{\"theme\":\"dark\",\"bg\":\"basalt\",\"primary\":\"bronze\"}", forceSetReaderSettings: "{\"width\":840,\"textWidth\":680,\"brightness\":100,\"gap\":0,\"textSize\":17,\"letterSpacing\":0,\"progressRail\":true,\"barTap\":\"single\"}", sso: "ok", serie: "comic-la-reg10-05-2025del-caza-dragones" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/user", write: false, fn: "getApiUser2", invoke: () => getApiUser2() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters", write: false, fn: "getApiSeriesChaptersBySerie2", invoke: () => getApiSeriesChaptersBySerie2({ page: "1", direction: "desc", type: "comic", serie: "las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/oda-de-los-valientes/chapters", write: false, fn: "getApiSeriesChaptersBySerie2", invoke: () => getApiSeriesChaptersBySerie2({ page: "1", direction: "desc", type: "comic", serie: "oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/guerrero-cyberpunk/chapters", write: false, fn: "getApiSeriesChaptersBySerie2", invoke: () => getApiSeriesChaptersBySerie2({ page: "1", direction: "desc", type: "comic", serie: "guerrero-cyberpunk" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/la-reg10-05-2025del-caza-dragones/chapters", write: false, fn: "getApiSeriesChaptersBySerie2", invoke: () => getApiSeriesChaptersBySerie2({ page: "1", direction: "desc", type: "comic", serie: "la-reg10-05-2025del-caza-dragones" }) },
    { method: "GET", label: "GET https://media.ikigaimangas.cloud/posts/misc/btn_close-1.jpg", write: false, fn: "getPostsMiscBtnClose1Jpg", invoke: () => getPostsMiscBtnClose1Jpg() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status", write: false, fn: "getApiSeriesStatusBySerie2", invoke: () => getApiSeriesStatusBySerie2({ serie: "las-conspiraciones-del-mercenario-regresado-20261221-080456051" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/oda-de-los-valientes/status", write: false, fn: "getApiSeriesStatusBySerie2", invoke: () => getApiSeriesStatusBySerie2({ serie: "oda-de-los-valientes" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/guerrero-cyberpunk/status", write: false, fn: "getApiSeriesStatusBySerie2", invoke: () => getApiSeriesStatusBySerie2({ serie: "guerrero-cyberpunk" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/la-reg10-05-2025del-caza-dragones/status", write: false, fn: "getApiSeriesStatusBySerie2", invoke: () => getApiSeriesStatusBySerie2({ serie: "la-reg10-05-2025del-caza-dragones" }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/series/like", write: true, fn: "postApiSeriesLike", invoke: () => postApiSeriesLike({ id: 1772, type: "comic" }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark", write: true, fn: "postApiSeriesBookmark", invoke: () => postApiSeriesBookmark({ id: 1772, type: "comic" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/perfil", write: false, fn: "getPerfil2", invoke: () => getPerfil2() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/user/bookmarks", write: false, fn: "getApiUserByUser2", invoke: () => getApiUserByUser2({ page: "1", user: "bookmarks" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/user/comic-chapters", write: false, fn: "getApiUserByUser2", invoke: () => getApiUserByUser2({ page: "1", user: "comic-chapters" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/user/novel-chapters", write: false, fn: "getApiUserByUser2", invoke: () => getApiUserByUser2({ page: "1", user: "novel-chapters" }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/series/unlike", write: true, fn: "postApiSeriesUnlike", invoke: () => postApiSeriesUnlike({ id: 1429, type: "comic" }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/series/bookmark/remove", write: true, fn: "postApiSeriesBookmarkRemove", invoke: () => postApiSeriesBookmarkRemove({ id: 1429, type: "comic" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/perfil/historial-comic", write: false, fn: "getPerfilByPerfil", invoke: () => getPerfilByPerfil({ perfil: "historial-comic" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series", write: false, fn: "getSeries", invoke: () => getSeries() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/genres-statuses", write: false, fn: "getApiGenresStatuses", invoke: () => getApiGenresStatuses() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series/list", write: false, fn: "getApiSeriesList", invoke: () => getApiSeriesList() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/series", write: false, fn: "getApiSeries", invoke: () => getApiSeries({ page: "31", direction: "asc", type: "comic" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/img/480/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp", write: false, fn: "getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId", invoke: () => getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId({ imgId: "480" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/capitulos", write: false, fn: "getCapitulos", invoke: () => getCapitulos() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/new-chapters", write: false, fn: "getApiNewChapters", invoke: () => getApiNewChapters({ page: "2" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/series/comic-guerrero-cyberpunk/capitulo/{capitulo_id}", write: false, fn: "getSeriesCapituloBySerie", invoke: () => getSeriesCapituloBySerie({ serie: "comic-guerrero-cyberpunk", capituloId: "15" }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/views/track", write: true, fn: "postApiViewsTrack", invoke: () => postApiViewsTrack({ type: "comic", chapterId: 137126 }) },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/chapters/read", write: true, fn: "postApiChaptersRead", invoke: () => postApiChaptersRead({ chapterId: 137126, type: "comic" }) },
    { method: "GET", label: "GET https://static.crowment.com/halloween.json", write: false, fn: "getHalloweenJson", invoke: () => getHalloweenJson() },
    { method: "GET", label: "GET https://static.crowment.com/locales/comment-widget/es.json", write: false, fn: "getLocalesEsJsonByLocale", invoke: () => getLocalesEsJsonByLocale({ locale: "comment-widget" }) },
    { method: "GET", label: "GET https://api.crowment.com/api/apps/detail", write: false, fn: "getApiAppsDetail", invoke: () => getApiAppsDetail({ appKey: "6bbfd1adfec744754de8067b3e2efb69" }) },
    { method: "GET", label: "GET https://api.crowment.com/api/comments/mentionable-users", write: false, fn: "getApiCommentsByComment", invoke: () => getApiCommentsByComment({ pageId: "comic-1789-137126", appKey: "6bbfd1adfec744754de8067b3e2efb69", comment: "mentionable-users" }) },
    { method: "GET", label: "GET https://api.crowment.com/api/comments/tree", write: false, fn: "getApiCommentsByComment", invoke: () => getApiCommentsByComment({ pageId: "comic-1789-137126", appKey: "6bbfd1adfec744754de8067b3e2efb69", comment: "tree" }) },
    { method: "GET", label: "GET https://api.crowment.com/api/pages/reactions", write: false, fn: "getApiPagesReactions", invoke: () => getApiPagesReactions({ pageId: "comic-1789-137121", appKey: "6bbfd1adfec744754de8067b3e2efb69" }) },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/", write: false, fn: "get2", invoke: () => get2() },
    { method: "POST", label: "POST https://zonaolympus.unlimitedcalculators.com/api/sso/code", write: true, fn: "postApiSsoCode2", invoke: () => postApiSsoCode2() },
    { method: "GET", label: "GET https://zonaolympus.unlimitedcalculators.com/api/last-chapters", write: false, fn: "getApiLastChapters2", invoke: () => getApiLastChapters2() },
    { method: "GET", label: "GET https://olympusxyz.com/api/sso/consume", write: false, fn: "getApiSsoConsume2", invoke: () => getApiSsoConsume2({ code: "e860fcd8-2b27-4b4e-a810-3cfbaf32e45e", to: "/?forceSetTheme=%7B%22theme%22%3A%22dark%22%2C%22bg%22%3A%22basalt%22%2C%22primary%22%3A%22bronze%22%7D&forceSetReaderSettings=%7B%22width%22%3A840%2C%22textWidth%22%3A680%2C%22brightness%22%3A100%2C%22gap%22%3A0%2C%22textSize%22%3A17%2C%22letterSpacing%22%3A0%2C%22progressRail%22%3Atrue%2C%22barTap%22%3A%22single%22%7D" }) },
  ];
    // R10: destino final. Escrituras cuyo destino ≠ base (host externo,
    // iframes/CDN) NO siguen a RAE_BASE_URL: aunque apuntes a staging, esa
    // escritura iría al dominio externo REAL. Sin autorización explícita,
    // aborta antes de pedir confirmación (y antes de listar nada).
    if (WRITE && !EXTERNAL_OK) {
      const externas = endpoints.filter(e => e.write && dest(e.label) !== DESTINO);
      if (externas.length) {
        console.error("✖ --write con destinos EXTERNOS sin autorizar:");
        for (const e of externas) console.error(`   ${e.label} → ${dest(e.label)}`);
        console.error("   Esas escrituras van a OTRO host aunque RAE_BASE_URL apunte a staging.");
        console.error("   Si de verdad quieres escribirlas, exporta RAE_EXTERNAL_WRITES=1 (además de la confirmación normal).");
        process.exit(1);
      }
    }
  const writes = endpoints.filter((e) => e.write);
  let plan = endpoints.filter((e) => !e.write);
  // R8: smoke corto por defecto: una lectura por operación, máx. MAX_SMOKE.
  // --full recorre todas las variantes observadas de cada operación.
  if (!FULL && plan.length > MAX_SMOKE) {
    const vistos = new Set<string>();
    const corto: typeof plan = [];
    for (const e of plan) {
      const base = e.fn; // R8: una lectura por operación, no por variantes de ruta
      if (vistos.has(base)) continue;
      vistos.add(base);
      corto.push(e);
      if (corto.length >= MAX_SMOKE) break;
    }
    console.log(`Smoke corto: ${corto.length}/${plan.length} lecturas (usa --full para las ${plan.length})`);
    plan = corto;
  }
  if (!WRITE && writes.length > 0) {
    console.log(`Modo solo-lectura: ${writes.length} operación(es) de escritura omitidas (usa --write para incluirlas)`);
  }
  if (WRITE && writes.length > 0) {
    // las escrituras se muestran ANTES de ejecutar: método, ruta y destino
    console.log(`
⚠  --write: estás a punto de ejecutar ESCRITURAS — destinos FINALES:`);
    for (const w of writes) console.log(`   ${w.label} → ${dest(w.label)}`);
    if (!YES) {
      if (!process.stdin.isTTY) {
        console.log(`
Sin TTY interactiva: usa RAE_CONFIRM_WRITES=1 --yes para confirmar escrituras contra ${DESTINO} (solo staging/CI).`);
        process.exit(1);
      }
      process.stdout.write(`
¿Continuar? Estas operaciones mutan datos reales en ${[...new Set(writes.map(w => dest(w.label)))].join(", ")} [y/N] `);
      const answer = await new Promise<string>((resolve) => {
        process.stdin.setEncoding("utf8");
        process.stdin.once("data", (d) => resolve(String(d).trim().toLowerCase()));
      });
      if (answer !== "y" && answer !== "yes") {
        console.log("Cancelado: no se ejecutó ninguna escritura.");
        process.exit(1);
      }
    }
    // escrituras confirmadas: activar la guarda del cliente (las
    // funciones exportadas rechazan POST/PUT/PATCH/DELETE sin esto)
    setConfirmWrites(true);
    plan = [...plan, ...writes];
  }
  let ok = 0;
  let fail = 0;
  const latencias: number[] = [];
  for (const { label, write, invoke } of plan) {
    const t0 = Date.now();
    try {
      const data = await invoke();
      const ms = Date.now() - t0;
      latencias.push(ms);
      const resumen = data === null ? "sin cuerpo (204/304) → null" : JSON.stringify(data).slice(0, 100);
      console.log(`OK   ${label} (${ms} ms)${write ? " [write]" : ""} → ${resumen}`);
      ok++;
    } catch (e) {
      const ms = Date.now() - t0;
      if (e instanceof ApiError) {
        console.error(`FAIL ${label} (${ms} ms) → HTTP ${e.status}${e.requestId ? ` [${e.requestId}]` : ""}`);
      } else if (e instanceof ApiValidationError) {
        console.error(`FAIL ${label} (${ms} ms) → contrato: ${e.issues.slice(0, 2).join("; ")}`);
      } else if (e instanceof ApiParseError || e instanceof ApiTimeoutError) {
        console.error(`FAIL ${label} (${ms} ms) → ${e.message}`);
      } else {
        console.error(`FAIL ${label} (${ms} ms) → ${(e as Error).message}`);
      }
      fail++;
    }
    await new Promise((r) => setTimeout(r, 300)); // rate-limit amable
  }
  const p50 = latencias.length ? latencias.sort((a, b) => a - b)[Math.floor(latencias.length / 2)] : 0;
  const p95 = latencias.length ? latencias[Math.floor(latencias.length * 0.95)] : 0;
  console.log(`\n${ok} OK, ${fail} FAIL de ${plan.length} operaciones · latencia p50 ${p50} ms, p95 ${p95} ms`);
  if (fail > 0) throw new Error(`${fail} operación(es) fallaron`);
}

main().catch((e) => {
  console.error("Error fatal del demo:", e);
  process.exitCode = 1;
});
```

## check_fixture.ts

```typescript
/**
 * Verificación de contratos contra respuestas reales.
 *
 *   npx tsx check_fixture.ts                    # pide cada GET en vivo
 *   npx tsx check_fixture.ts fixtures/*.json    # valida fixtures guardados
 *
 * Un fixture es un JSON con { "fn": "getApiMangas", "body": {...} } o
 * directamente el cuerpo de la respuesta (se identifica por orden).
 * Sin red: guarda respuestas reales con curl durante una sesión en staging
 * y valídalas aquí antes de confiar en los tipos.
 *
 * Sale con exit 0 si todos los contratos cuadran; exit 1 si algún campo
 * REQUERIDO falta o tiene tipo incompatible, si un unknown llega con valor
 * (--strict-unknown), o si una verificación EN VIVO falla o no obtiene
 * respuesta: un fallo de red nunca se oculta como éxito.
 */
import process from "node:process";
import { readFileSync } from "node:fs";
import { validate, type Shape } from "./api_client.js";
import { SHAPE_PostApiLoginResponse, SHAPE_GetApiUserResponse, SHAPE_GetApiUserByUserResponse, SHAPE_GetApiLastChaptersResponse, SHAPE_GetApiSeriesChaptersBySerieResponse, SHAPE_PostApiSsoCodeResponse, SHAPE_GetApiSeriesStatusBySerieResponse, SHAPE_GetApiUser2Response, SHAPE_GetApiSeriesChaptersBySerie2Response, SHAPE_GetApiSeriesStatusBySerie2Response, SHAPE_PostApiSeriesLikeResponse, SHAPE_PostApiSeriesBookmarkResponse, SHAPE_GetApiUserByUser2Response, SHAPE_PostApiSeriesUnlikeResponse, SHAPE_PostApiSeriesBookmarkRemoveResponse, SHAPE_GetApiGenresStatusesResponse, SHAPE_GetApiSeriesListResponse, SHAPE_GetApiSeriesResponse, SHAPE_GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse, SHAPE_GetApiNewChaptersResponse, SHAPE_PostApiChaptersReadResponse, SHAPE_GetHalloweenJsonResponse, SHAPE_GetLocalesEsJsonByLocaleResponse, SHAPE_GetApiAppsDetailResponse, SHAPE_GetApiCommentsByCommentResponse, SHAPE_GetApiPagesReactionsResponse, SHAPE_PostApiSsoCode2Response, SHAPE_GetApiLastChapters2Response } from "./api_client.js";

const OPS = [
  { fn: "postApiLogin", method: "POST", path: "/api/login", shape: SHAPE_PostApiLoginResponse },
  { fn: "getApiUser", method: "GET", path: "/api/user", shape: SHAPE_GetApiUserResponse },
  { fn: "getApiUserByUser", method: "GET", path: "/api/user/{user}", shape: SHAPE_GetApiUserByUserResponse },
  { fn: "getApiLastChapters", method: "GET", path: "/api/last-chapters", shape: SHAPE_GetApiLastChaptersResponse },
  { fn: "getApiSeriesChaptersBySerie", method: "GET", path: "/api/series/{serie}/chapters", shape: SHAPE_GetApiSeriesChaptersBySerieResponse },
  { fn: "postApiSsoCode", method: "POST", path: "/api/sso/code", shape: SHAPE_PostApiSsoCodeResponse },
  { fn: "getApiSeriesStatusBySerie", method: "GET", path: "/api/series/{serie}/status", shape: SHAPE_GetApiSeriesStatusBySerieResponse },
  { fn: "getApiUser2", method: "GET", path: "/api/user", shape: SHAPE_GetApiUser2Response },
  { fn: "getApiSeriesChaptersBySerie2", method: "GET", path: "/api/series/{serie}/chapters", shape: SHAPE_GetApiSeriesChaptersBySerie2Response },
  { fn: "getApiSeriesStatusBySerie2", method: "GET", path: "/api/series/{serie}/status", shape: SHAPE_GetApiSeriesStatusBySerie2Response },
  { fn: "postApiSeriesLike", method: "POST", path: "/api/series/like", shape: SHAPE_PostApiSeriesLikeResponse },
  { fn: "postApiSeriesBookmark", method: "POST", path: "/api/series/bookmark", shape: SHAPE_PostApiSeriesBookmarkResponse },
  { fn: "getApiUserByUser2", method: "GET", path: "/api/user/{user}", shape: SHAPE_GetApiUserByUser2Response },
  { fn: "postApiSeriesUnlike", method: "POST", path: "/api/series/unlike", shape: SHAPE_PostApiSeriesUnlikeResponse },
  { fn: "postApiSeriesBookmarkRemove", method: "POST", path: "/api/series/bookmark/remove", shape: SHAPE_PostApiSeriesBookmarkRemoveResponse },
  { fn: "getApiGenresStatuses", method: "GET", path: "/api/genres-statuses", shape: SHAPE_GetApiGenresStatusesResponse },
  { fn: "getApiSeriesList", method: "GET", path: "/api/series/list", shape: SHAPE_GetApiSeriesListResponse },
  { fn: "getApiSeries", method: "GET", path: "/api/series", shape: SHAPE_GetApiSeriesResponse },
  { fn: "getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId", method: "GET", path: "/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp", shape: SHAPE_GetImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgIdResponse },
  { fn: "getApiNewChapters", method: "GET", path: "/api/new-chapters", shape: SHAPE_GetApiNewChaptersResponse },
  { fn: "postApiChaptersRead", method: "POST", path: "/api/chapters/read", shape: SHAPE_PostApiChaptersReadResponse },
  { fn: "getHalloweenJson", method: "GET", path: "/halloween.json", shape: SHAPE_GetHalloweenJsonResponse },
  { fn: "getLocalesEsJsonByLocale", method: "GET", path: "/locales/{locale}/es.json", shape: SHAPE_GetLocalesEsJsonByLocaleResponse },
  { fn: "getApiAppsDetail", method: "GET", path: "/api/apps/detail", shape: SHAPE_GetApiAppsDetailResponse },
  { fn: "getApiCommentsByComment", method: "GET", path: "/api/comments/{comment}", shape: SHAPE_GetApiCommentsByCommentResponse },
  { fn: "getApiPagesReactions", method: "GET", path: "/api/pages/reactions", shape: SHAPE_GetApiPagesReactionsResponse },
  { fn: "postApiSsoCode2", method: "POST", path: "/api/sso/code", shape: SHAPE_PostApiSsoCode2Response },
  { fn: "getApiLastChapters2", method: "GET", path: "/api/last-chapters", shape: SHAPE_GetApiLastChapters2Response }
];

interface Report { fn: string; issues: string[]; unknownWithValue: string[] }

/** Recorre el shape y anota los campos tipados unknown que llegaron con valor. */
function unknownWithValue(body: unknown, shape: Shape, path: string, out: string[]): void {
  if (shape === null || shape === undefined) return;
  if (typeof shape !== "object" || Array.isArray(shape)) return;
  if ("__opt" in shape) {
    if (shape.__opt === null && body !== undefined && body !== null) out.push(`${path} (llegó ${typeof body}: ${JSON.stringify(body).slice(0, 60)})`);
    else if (shape.__opt !== null) unknownWithValue(body, shape.__opt, path, out);
    return;
  }
  if ("__array" in shape) {
    if (Array.isArray(body) && shape.__array) body.forEach((item, i) => unknownWithValue(item, shape.__array!, `${path}[${i}]`, out));
    return;
  }
  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    for (const [k, sub] of Object.entries(shape)) {
      if (k === "__empty_object") continue;
      if (k in body) unknownWithValue((body as Record<string, unknown>)[k], sub, `${path}.${k}`, out);
    }
  }
}

function checkOne(fn: string, body: unknown): Report {
  const op = OPS.find(o => o.fn === fn);
  const issues: string[] = [];
  const unknown: string[] = [];
  if (!op) return { fn, issues: [`operación desconocida: ${fn}`], unknownWithValue: [] };
  validate(body, op.shape, "$", issues);
  unknownWithValue(body, op.shape, "$", unknown);
  return { fn, issues, unknownWithValue: unknown };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const strictUnknown = args.includes("--strict-unknown");
  const files = args.filter(a => !a.startsWith("--"));
  const reports: Report[] = [];
  let bad = 0;

  if (files.length) {
    for (const f of files) {
      let parsed: unknown;
      try { parsed = JSON.parse(readFileSync(f, "utf-8")); } catch (err) {
        console.error(`FAIL ${f}: JSON ilegible (${(err as Error).message})`);
        process.exitCode = 1;
        continue;
      }
      const fn = parsed && typeof parsed === "object" && "fn" in parsed && typeof (parsed as { fn: unknown }).fn === "string"
        ? (parsed as { fn: string }).fn
        : OPS[reports.length % OPS.length].fn; // sin "fn": por orden
      const body = parsed && typeof parsed === "object" && "body" in parsed ? (parsed as { body: unknown }).body : parsed;
      reports.push(checkOne(fn, body));
    }
  } else {
    // en vivo: solo GET (nunca escrituras desde una herramienta de verificación)
    const reads = OPS.filter(o => o.method === "GET" || o.method === "HEAD");
    if (!reads.length) { console.log("sin operaciones de lectura para verificar"); return; }
    const { setBaseUrl, postApiLogin, getApiUser, getApiUserByUser, getApiLastChapters, getApiSeriesChaptersBySerie, postApiSsoCode, getApiSeriesStatusBySerie, getApiUser2, getApiSeriesChaptersBySerie2, getApiSeriesStatusBySerie2, postApiSeriesLike, postApiSeriesBookmark, getApiUserByUser2, postApiSeriesUnlike, postApiSeriesBookmarkRemove, getApiGenresStatuses, getApiSeriesList, getApiSeries, getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId, getApiNewChapters, postApiChaptersRead, getHalloweenJson, getLocalesEsJsonByLocale, getApiAppsDetail, getApiCommentsByComment, getApiPagesReactions, postApiSsoCode2, getApiLastChapters2 } = await import("./api_client.js");
    // apunta a staging/local sin tocar código, igual que el demo
    if (process.env.RAE_BASE_URL) setBaseUrl(process.env.RAE_BASE_URL);
    const call: Record<string, () => Promise<unknown>> = {
      "postApiLogin": () => postApiLogin(),
      "getApiUser": () => getApiUser(),
      "getApiUserByUser": () => getApiUserByUser(),
      "getApiLastChapters": () => getApiLastChapters(),
      "getApiSeriesChaptersBySerie": () => getApiSeriesChaptersBySerie(),
      "postApiSsoCode": () => postApiSsoCode(),
      "getApiSeriesStatusBySerie": () => getApiSeriesStatusBySerie(),
      "getApiUser2": () => getApiUser2(),
      "getApiSeriesChaptersBySerie2": () => getApiSeriesChaptersBySerie2(),
      "getApiSeriesStatusBySerie2": () => getApiSeriesStatusBySerie2(),
      "postApiSeriesLike": () => postApiSeriesLike(),
      "postApiSeriesBookmark": () => postApiSeriesBookmark(),
      "getApiUserByUser2": () => getApiUserByUser2(),
      "postApiSeriesUnlike": () => postApiSeriesUnlike(),
      "postApiSeriesBookmarkRemove": () => postApiSeriesBookmarkRemove(),
      "getApiGenresStatuses": () => getApiGenresStatuses(),
      "getApiSeriesList": () => getApiSeriesList(),
      "getApiSeries": () => getApiSeries(),
      "getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId": () => getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId(),
      "getApiNewChapters": () => getApiNewChapters(),
      "postApiChaptersRead": () => postApiChaptersRead(),
      "getHalloweenJson": () => getHalloweenJson(),
      "getLocalesEsJsonByLocale": () => getLocalesEsJsonByLocale(),
      "getApiAppsDetail": () => getApiAppsDetail(),
      "getApiCommentsByComment": () => getApiCommentsByComment(),
      "getApiPagesReactions": () => getApiPagesReactions(),
      "postApiSsoCode2": () => postApiSsoCode2(),
      "getApiLastChapters2": () => getApiLastChapters2()
    };
    for (const op of reads) {
      // R8: los errores de la petición NO se tragan: una verificación en vivo
      // fallida es un fallo del reporte (exit 1), no un WARN que sale en 0.
      let body: unknown;
      try {
        body = call[op.fn] ? await call[op.fn]() : undefined;
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        console.log(`FAIL ${op.fn}`);
        console.log(`     en vivo: ${msg}`);
        bad++;
        continue;
      }
      if (body === null || body === undefined) {
        console.log(`FAIL ${op.fn}`);
        console.log(`     en vivo: sin respuesta`);
        bad++;
        continue;
      }
      reports.push(checkOne(op.fn, body));
    }
  }

  for (const r of reports) {
    if (r.issues.length) {
      bad++;
      console.log(`FAIL ${r.fn}`);
      for (const i of r.issues.slice(0, 5)) console.log(`     ${i}`);
    } else if (r.unknownWithValue.length) {
      if (strictUnknown) bad++;
      console.log(`${strictUnknown ? "FAIL" : "WARN"} ${r.fn}: ${r.unknownWithValue.length} campo(s) unknown con valor`);
      for (const u of r.unknownWithValue.slice(0, 5)) console.log(`     ${u}`);
      if (!strictUnknown) console.log("     (recaptura el tráfico para tiparlos; --strict-unknown para tratarlo como error)");
    } else {
      console.log(`OK   ${r.fn}`);
    }
  }
  if (bad) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
```

## client_behavior.test.ts

```typescript
/**
 * Suite de comportamiento del cliente generado — fetch simulado, sin red.
 *
 *   npm test        (tsx --test client_behavior.test.ts)
 *
 * Cubre: éxito JSON, cuerpo vacío (204), error HTTP tipado, timeout durante
 * la lectura del cuerpo, cancelación (AbortSignal), reintentos con backoff,
 * JSON malformado, los campos unknown presente/ausente/null y la guarda de
 * escrituras: POST sin confirmar no toca la red, confirmado sí, el flag
 * global setConfirmWrites() y su independencia de las instancias, y el
 * bloqueo de PUT/PATCH/DELETE.
 * Si un día se regenera el cliente con otro contrato, esta suite sigue
 * pasando: usa SHAPE reales importadas del propio cliente.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { ApiClient, ApiError, ApiParseError, ApiTimeoutError, ApiValidationError, ApiWriteGuardError, createApiClient, setBaseUrl, setConfirmWrites, postApiEvent, validate, SHAPE_PostApiLoginResponse, type Shape } from "./api_client.js";

// respuesta válida según el contrato real de postApiLogin: sirve
// como canario de que el SHAPE exportado y el validador siguen casando.
const CANARY = {};

function mkClient(fetchImpl: typeof fetch, opts: Record<string, unknown> = {}): ApiClient {
  return new ApiClient({ baseUrl: "http://api.test", fetchImpl, ...opts });
}
function okJson(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
}
const asFetch = (impl: (url: URL, init?: RequestInit) => Promise<Response>): typeof fetch =>
  ((input: RequestInfo | URL, init?: RequestInit) => impl(new URL(String(input)), init)) as unknown as typeof fetch;

test("éxito JSON: valida contra el SHAPE real y devuelve el cuerpo", async () => {
  if (CANARY === null) return;
  const api = mkClient(asFetch(async () => okJson(CANARY)) as typeof fetch);
  const out = await api.request("GET", "/api/x", SHAPE_PostApiLoginResponse, {});
  assert.deepEqual(JSON.parse(JSON.stringify(out)), CANARY);
});

test("cuerpo vacío 204 → null (sin intentar parsear)", async () => {
  const api = mkClient(asFetch(async () => new Response(null, { status: 204 })) as typeof fetch);
  const out = await api.request<null>("GET", "/api/x", SHAPE_PostApiLoginResponse, {});
  assert.equal(out, null);
});

test("error HTTP: ApiError con status, path y detalle truncado", async () => {
  const api = mkClient(asFetch(async () => new Response("nope", { status: 404, headers: { "x-request-id": "req-1" } })) as typeof fetch, { retries: 0 });
  await assert.rejects(
    api.request("GET", "/api/x", null, {}),
    (e: unknown) => e instanceof ApiError && e.status === 404 && /api\/x/.test(e.path) && e.requestId === "req-1",
  );
});

test("timeout durante la LECTURA del cuerpo → ApiTimeoutError (no un hang)", async () => {
  const api = mkClient(asFetch(async () => new Response(
    new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('{"data":')); /* nunca cierra */ },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  )) as typeof fetch, { timeoutMs: 250, retries: 0 });
  const t0 = Date.now();
  await assert.rejects(
    api.request("GET", "/api/x", null, {}),
    (e: unknown) => e instanceof ApiTimeoutError && Date.now() - t0 >= 200,
  );
});

test("cancelación del usuario: el error original se propaga sin reinterpretar", async () => {
  const ac = new AbortController();
  const api = mkClient(asFetch((_u, init) => new Promise<Response>((_res, rej) => {
    (init?.signal as AbortSignal).addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
  })) as typeof fetch, { timeoutMs: 5_000, retries: 0 });
  const p = api.request("GET", "/api/x", null, { signal: ac.signal });
  ac.abort();
  await assert.rejects(p, (e: unknown) => (e as Error).name === "AbortError");
});

test("reintentos: 502 → 200 en el 2.º intento con backoff (GET idempotente)", async () => {
  let calls = 0;
  const api = mkClient(asFetch(async () => {
    calls++;
    return calls === 1 ? new Response("bad gateway", { status: 502 }) : okJson(CANARY);
  }) as typeof fetch, { retries: 2 });
  const out = await api.request("GET", "/api/x", SHAPE_PostApiLoginResponse, {});
  assert.equal(calls, 2);
  assert.ok(out, "segundo intento con cuerpo válido");
});

test("sin reintentos en POST (no idempotente) aunque sea 502", async () => {
  let calls = 0;
  // confirmWrites: la guarda de escrituras bloquearía el POST antes de la red
  const api = mkClient(asFetch(async () => { calls++; return new Response("bad", { status: 502 }); }) as typeof fetch, { retries: 2, confirmWrites: true });
  await assert.rejects(api.request("POST", "/api/x", null, { method: "POST", body: "{}" }), (e: unknown) => (e as ApiError).status === 502);
  assert.equal(calls, 1);
});

test("JSON malformado con content-type json → ApiParseError", async () => {
  const api = mkClient(asFetch(async () => new Response("{no-es-json", { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch, { retries: 0 });
  await assert.rejects(api.request("GET", "/api/x", SHAPE_PostApiLoginResponse, {}), (e: unknown) => e instanceof ApiParseError);
});

test("campos unknown: presente / ausente / null pasan; requerido ausente falla", async () => {
  const shape = {"__empty_object":true} as Shape;
  if (CANARY === null) return;
  // localiza la ruta del primer campo __opt:null (unknown) del contrato
  const findUnknownPath = (sh: Shape, prefix: string[] = []): string[] | null => {
    if (!sh || typeof sh !== "object" || Array.isArray(sh) || "__array" in sh || "__empty_object" in sh) return null;
    if ("__opt" in sh) return sh.__opt === null ? prefix : findUnknownPath(sh.__opt, prefix);
    for (const [k, sub] of Object.entries(sh)) {
      const hit = findUnknownPath(sub, [...prefix, k]);
      if (hit) return hit;
    }
    return null;
  };
  const path = findUnknownPath(shape);
  if (!path) return; // este contrato no tiene campos unknown: nada que probar aquí
  const get = (obj: unknown, p: string[]): unknown =>
    p.reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], obj);
  const set = (obj: unknown, p: string[], v: unknown): unknown => {
    if (!p.length) return v;
    const [head, ...rest] = p;
    const src = (obj ?? {}) as Record<string, unknown>;
    return { ...src, [head]: set(src[head], rest, v) };
  };
  const canary = CANARY as unknown;
  for (const v of ["Fulano", null]) {
    const issues: string[] = [];
    validate(set(canary, path, v), shape, "$", issues);
    assert.deepEqual(issues, [], `unknown=${JSON.stringify(v)} en ${path.join(".")} debe validar`);
  }
  const issuesAbsent: string[] = [];
  validate(canary, shape, "$", issuesAbsent); // ausente por construcción
  assert.deepEqual(issuesAbsent, [], "canario base valida");
});

test("requerido ausente → ApiValidationError (el validador sigue protegiendo)", async () => {
  if (CANARY === null) return;
  const shape = {"__empty_object":true} as Shape;
  const firstKey = Object.keys(shape as Record<string, unknown>)[0];
  const canary = { ...(CANARY as Record<string, unknown>) };
  delete canary[firstKey];
  const issues: string[] = [];
  validate(canary, shape, "$", issues);
  assert.ok(issues.length > 0, `borrar ${firstKey} debe producir issues`);
});

test("guarda de escrituras: POST sin confirmar lanza ApiWriteGuardError y NO llama a fetch", async () => {
  let calls = 0;
  const impl = asFetch(async () => { calls++; return okJson(CANARY ?? {}); }) as typeof fetch;
  const api = mkClient(impl); // sin confirmWrites: false por defecto
  await assert.rejects(
    api.request("POST", "/api/x", null, { body: "{}" }),
    (e: unknown) => e instanceof ApiWriteGuardError && /POST \/api\/x/.test(String((e as ApiWriteGuardError).operation)),
  );
  assert.equal(calls, 0, "la guarda se lanza ANTES de tocar la red: fetch no debe ejecutarse");
});

test("guarda de escrituras: con confirmWrites: true el POST se ejecuta", async () => {
  let calls = 0;
  const impl = asFetch(async () => { calls++; return new Response(null, { status: 204 }); }) as typeof fetch;
  const api = mkClient(impl, { confirmWrites: true });
  const out = await api.request<null>("POST", "/api/x", null, { body: "{}" });
  assert.equal(out, null);
  assert.equal(calls, 1, "con la confirmación activa el POST llega a la red");
});

// ---- guarda de escrituras: flag GLOBAL (funciones exportadas) e INSTANCIA ----
// Las funciones exportadas usan un cliente por defecto que captura globalThis.fetch
// al crearse; se fuerza su recreación con una baseUrl distinta en cada prueba y se
// restaura todo el estado global al terminar (el resto de la suite no se contamina).
let urlSeq = 0;
async function conEstadoGlobal(fn: (calls: { n: number }) => Promise<void>, respuesta: () => Response = () => new Response(null, { status: 204 })): Promise<void> {
  const fetchOriginal = globalThis.fetch;
  const calls = { n: 0 };
  globalThis.fetch = (async () => { calls.n++; return respuesta(); }) as unknown as typeof fetch;
  setBaseUrl(`http://global-${++urlSeq}.test`);
  setConfirmWrites(false);
  try {
    await fn(calls);
  } finally {
    setConfirmWrites(false);
    globalThis.fetch = fetchOriginal;
  }
}

test("flag global: postApiEvent() sin setConfirmWrites lanza ApiWriteGuardError y NO llama a fetch", async () => {
  await conEstadoGlobal(async (calls) => {
    await assert.rejects(() => postApiEvent({}), (e: unknown) => e instanceof ApiWriteGuardError);
    assert.equal(calls.n, 0, "la guarda actúa antes de la red");
  });
});

test("flag global: setConfirmWrites(true) habilita el POST y setConfirmWrites(false) lo vuelve a bloquear", async () => {
  await conEstadoGlobal(async (calls) => {
    setConfirmWrites(true);
    assert.equal(await postApiEvent({}), null);
    assert.equal(calls.n, 1, "confirmado: el POST llega a la red");
    setConfirmWrites(false);
    await assert.rejects(() => postApiEvent({}), ApiWriteGuardError);
    assert.equal(calls.n, 1, "desactivado de nuevo: no hay una segunda llamada");
  });
});

test("independencia: el flag global NO habilita una instancia creada sin confirmWrites", async () => {
  await conEstadoGlobal(async (calls) => {
    setConfirmWrites(true);
    const instancia = createApiClient({ baseUrl: "http://instancia.test" }); // sin confirmWrites
    await assert.rejects(() => instancia.request("POST", "/api/x", null, { body: "{}" }), ApiWriteGuardError);
    assert.equal(calls.n, 0, "la instancia sigue bloqueada aunque el global esté activo");
  });
});

test("independencia: una instancia con confirmWrites: true escribe aunque el flag global esté desactivado", async () => {
  await conEstadoGlobal(async (calls) => {
    // global desactivado (por defecto en conEstadoGlobal)
    const instancia = createApiClient({ baseUrl: "http://instancia.test", confirmWrites: true });
    assert.equal(await instancia.request<null>("POST", "/api/x", null, { body: "{}" }), null);
    assert.equal(calls.n, 1, "la instancia confirmada escribe");
    await assert.rejects(() => postApiEvent({}), ApiWriteGuardError); // y el global sigue bloqueado
    assert.equal(calls.n, 1, "el global no se habilitó por efecto de la instancia");
  });
});

test("la guarda no afecta a las lecturas: GET pasa sin confirmWrites (global ni instancia)", async () => {
  await conEstadoGlobal(async (calls) => {
    const instancia = createApiClient({ baseUrl: "http://instancia.test", fetchImpl: asFetch(async () => { calls.n++; return okJson({}); }) });
    await instancia.request("GET", "/api/x", null, {});
    assert.equal(calls.n, 1, "GET llega a la red sin confirmación");
  });
});

test("guarda: PUT, PATCH y DELETE también se bloquean antes de tocar la red", async () => {
  let calls = 0;
  const api = mkClient(asFetch(async () => { calls++; return okJson({}); }) as typeof fetch);
  for (const metodo of ["PUT", "PATCH", "DELETE"] as const) {
    await assert.rejects(() => api.request(metodo, "/api/x", null, { body: "{}" }), ApiWriteGuardError, `${metodo} debe bloquearse`);
  }
  assert.equal(calls, 0);
});
```

## tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": [
      "ES2022",
      "DOM"
    ],
    "types": [
      "node"
    ],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": [
    "api_client.ts",
    "demo.ts",
    "check_fixture.ts",
    "client_behavior.test.ts"
  ]
}
```

## package.json

```json
{
  "name": "olympusscan",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "demo": "tsx demo.ts",
    "demo:write": "tsx demo.ts --write",
    "typecheck": "tsc --noEmit",
    "test": "tsx --test client_behavior.test.ts",
    "check:fixtures": "tsx check_fixture.ts"
  },
  "devDependencies": {
    "tsx": "^4",
    "typescript": "^5",
    "@types/node": "^22"
  }
}
```

## README.md

````markdown
# Cliente API · OlympusScan

Generado con **rae-web** (modo manual) en TypeScript.

## Operaciones

Este cliente expone **44 operaciones** (funciones exportadas y métodos de `ApiClient`), consolidadas desde las 226 llamadas capturadas. Las que comparten método y plantilla de ruta se unen en una sola función con la unión de sus parámetros.

| # | Función | Método | Ruta | Host | Llamadas | Parámetros |
|---|---------|--------|------|------|----------|------------|
| 1 | `get` | GET | `/` | `olympusxyz.com` | 3 | `forceSetTheme`, `forceSetReaderSettings`, `sso` |
| 2 | `postApiEvent` | POST | `/api/event` | `up.swordflake.com` | 42 | `n`, `v`, `u`, `d`, `r` |
| 3 | `getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi` | GET | `/cdn-cgi/{cdn_cgi}/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal` | `challenges.cloudflare.com` | 1 | `lang`, `cdnCgi` |
| 4 | `postApiLogin` | POST | `/api/login` | `olympusxyz.com` | 1 | `email`, `password`, `remember`, `turnstileToken` |
| 5 | `getApiUser` | GET | `/api/user` | `olympusxyz.com` | 8 | — |
| 6 | `getApiUserByUser` | GET | `/api/user/{user}` | `olympusxyz.com` | 12 | `page`, `user` |
| 7 | `getApiLastChapters` | GET | `/api/last-chapters` | `olympusxyz.com` | 3 | — |
| 8 | `getPerfil` | GET | `/perfil` | `olympusxyz.com` | 2 | — |
| 9 | `getSeriesBySerie` | GET | `/series/{serie}` | `olympusxyz.com` | 2 | `serie` |
| 10 | `getApiSeriesChaptersBySerie` | GET | `/api/series/{serie}/chapters` | `olympusxyz.com` | 3 | `page`, `direction`, `type`, `serie` |
| 11 | `postApiSsoCode` | POST | `/api/sso/code` | `olympusxyz.com` | 2 | — |
| 12 | `getApiSsoConsume` | GET | `/api/sso/consume` | `zonaolympus.unlimitedcalculators.com` | 2 | `code`, `to` |
| 13 | `getApiSeriesStatusBySerie` | GET | `/api/series/{serie}/status` | `olympusxyz.com` | 3 | `serie` |
| 14 | `getSeriesBySerie` | GET | `/series/{serie}` | `zonaolympus.unlimitedcalculators.com` | 7 | `forceSetTheme`, `forceSetReaderSettings`, `sso`, `serie` |
| 15 | `getApiUser` | GET | `/api/user` | `zonaolympus.unlimitedcalculators.com` | 23 | — |
| 16 | `getApiSeriesChaptersBySerie` | GET | `/api/series/{serie}/chapters` | `zonaolympus.unlimitedcalculators.com` | 6 | `page`, `direction`, `type`, `serie` |
| 17 | `getPostsMiscBtnClose1Jpg` | GET | `/posts/misc/btn_close-1.jpg` | `media.ikigaimangas.cloud` | 16 | — |
| 18 | `getApiSeriesStatusBySerie` | GET | `/api/series/{serie}/status` | `zonaolympus.unlimitedcalculators.com` | 6 | `serie` |
| 19 | `postApiSeriesLike` | POST | `/api/series/like` | `zonaolympus.unlimitedcalculators.com` | 2 | `id`, `type` |
| 20 | `postApiSeriesBookmark` | POST | `/api/series/bookmark` | `zonaolympus.unlimitedcalculators.com` | 2 | `id`, `type` |
| 21 | `getPerfil` | GET | `/perfil` | `zonaolympus.unlimitedcalculators.com` | 1 | — |
| 22 | `getApiUserByUser` | GET | `/api/user/{user}` | `zonaolympus.unlimitedcalculators.com` | 6 | `page`, `user` |
| 23 | `postApiSeriesUnlike` | POST | `/api/series/unlike` | `zonaolympus.unlimitedcalculators.com` | 2 | `id`, `type` |
| 24 | `postApiSeriesBookmarkRemove` | POST | `/api/series/bookmark/remove` | `zonaolympus.unlimitedcalculators.com` | 2 | `id`, `type` |
| 25 | `getPerfilByPerfil` | GET | `/perfil/{perfil}` | `zonaolympus.unlimitedcalculators.com` | 1 | `perfil` |
| 26 | `getSeries` | GET | `/series` | `zonaolympus.unlimitedcalculators.com` | 2 | `genero` |
| 27 | `getApiGenresStatuses` | GET | `/api/genres-statuses` | `zonaolympus.unlimitedcalculators.com` | 2 | — |
| 28 | `getApiSeriesList` | GET | `/api/series/list` | `zonaolympus.unlimitedcalculators.com` | 2 | — |
| 29 | `getApiSeries` | GET | `/api/series` | `zonaolympus.unlimitedcalculators.com` | 24 | `page`, `direction`, `type`, `genres` |
| 30 | `getImgOgLpPPD3FndMZ1OPjgKWmOplHYn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rsApMFFJ45mEaXsUrPYgmDqRB8cT0WebpByImgId` | GET | `/img/{img_id}/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp` | `zonaolympus.unlimitedcalculators.com` | 1 | `imgId` |
| 31 | `getCapitulos` | GET | `/capitulos` | `zonaolympus.unlimitedcalculators.com` | 6 | `page` |
| 32 | `getApiNewChapters` | GET | `/api/new-chapters` | `zonaolympus.unlimitedcalculators.com` | 2 | `page` |
| 33 | `getSeriesCapituloBySerie` | GET | `/series/{serie}/capitulo/{capitulo_id}` | `zonaolympus.unlimitedcalculators.com` | 3 | `serie`, `capituloId` |
| 34 | `postApiViewsTrack` | POST | `/api/views/track` | `zonaolympus.unlimitedcalculators.com` | 2 | `type`, `chapterId` |
| 35 | `postApiChaptersRead` | POST | `/api/chapters/read` | `zonaolympus.unlimitedcalculators.com` | 3 | `chapterId`, `type` |
| 36 | `getHalloweenJson` | GET | `/halloween.json` | `static.crowment.com` | 3 | — |
| 37 | `getLocalesEsJsonByLocale` | GET | `/locales/{locale}/es.json` | `static.crowment.com` | 3 | `locale` |
| 38 | `getApiAppsDetail` | GET | `/api/apps/detail` | `api.crowment.com` | 3 | `appKey` |
| 39 | `getApiCommentsByComment` | GET | `/api/comments/{comment}` | `api.crowment.com` | 6 | `pageId`, `appKey`, `page`, `sort`, `comment` |
| 40 | `getApiPagesReactions` | GET | `/api/pages/reactions` | `api.crowment.com` | 2 | `pageId`, `appKey` |
| 41 | `get` | GET | `/` | `zonaolympus.unlimitedcalculators.com` | 1 | — |
| 42 | `postApiSsoCode` | POST | `/api/sso/code` | `zonaolympus.unlimitedcalculators.com` | 1 | — |
| 43 | `getApiLastChapters` | GET | `/api/last-chapters` | `zonaolympus.unlimitedcalculators.com` | 1 | — |
| 44 | `getApiSsoConsume` | GET | `/api/sso/consume` | `olympusxyz.com` | 1 | `code`, `to` |

### Ejemplo

```ts
import { get, getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi } from "./api_client.js";

const lista = await get();
const detalle = await getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi({ cdnCgi: "valor" });
```

Los valores observados en la captura van como **valores por defecto** de cada función: sobrescríbelos al llamar.

## Escrituras y guarda (`confirmWrites`)

Las operaciones de escritura (`postApiEvent`, `postApiLogin`, `postApiSsoCode`, `postApiSeriesLike`, `postApiSeriesBookmark`, `postApiSeriesUnlike`, `postApiSeriesBookmarkRemove`, `postApiViewsTrack`, `postApiChaptersRead`, `postApiSsoCode`) **están bloqueadas por defecto**. Cualquier `POST`, `PUT`, `PATCH` o `DELETE` lanza `ApiWriteGuardError` **antes de construir la URL o tocar la red** (no se hace ningún `fetch`). Las lecturas (`GET`, `HEAD`) no se ven afectadas.

Hay dos formas de habilitarlas. Son **independientes** entre sí:

| Forma | Alcance | Úsala para |
|-------|---------|------------|
| `createApiClient({ baseUrl, confirmWrites: true })` | **Solo esa instancia**. Las demás siguen bloqueadas | Apps y plugins (recomendada) |
| `setConfirmWrites(true)` | **Todas las funciones exportadas** del proceso. No afecta a las instancias | Scripts simples y el demo |

```ts
import { createApiClient, setConfirmWrites, postApiEvent, ApiWriteGuardError } from "./api_client.js";

// Recomendado: instancia aislada
const api = createApiClient({ baseUrl: "https://tu-staging", confirmWrites: true });
await api.postApiEvent({});

// Alternativa global (afecta a todas las funciones exportadas)
setConfirmWrites(true);
await postApiEvent({});
setConfirmWrites(false); // vuelve a bloquear

// Sin confirmar:
try { await postApiEvent({}); } catch (e) { if (e instanceof ApiWriteGuardError) console.error(e.operation); }
```

Notas:

- Es un cambio incompatible respecto a versiones anteriores: si tu código ya llamaba a las escrituras, ahora lanza `ApiWriteGuardError` hasta que actives una de las dos formas.
- Habilitar una instancia **no** habilita el flag global, y activar el flag global **no** habilita instancias creadas sin `confirmWrites`.
- Registrar vistas o enviar reportes **no son operaciones inocuas**: apunta a staging o a datos de prueba.

## Autenticación detectada

- **/**: cookies: nuxt-session
- **/api/login**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/last-chapters**: cookies: nuxt-session
- **/perfil**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/bookmarks**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/bookmarks**: cookies: nuxt-session
- **/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters**: cookies: nuxt-session
- **/api/sso/code**: cookies: nuxt-session
- **/api/sso/consume**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status**: cookies: nuxt-session
- **/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/bookmarks**: cookies: nuxt-session
- **/**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/last-chapters**: cookies: nuxt-session
- **/series/comic-oda-de-los-valientes**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/chapters**: cookies: nuxt-session
- **/api/sso/code**: cookies: nuxt-session
- **/api/sso/consume**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/status**: cookies: nuxt-session
- **/series/comic-oda-de-los-valientes**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/chapters**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/status**: cookies: nuxt-session
- **/api/series/like**: cookies: nuxt-session
- **/api/series/bookmark**: cookies: nuxt-session
- **/perfil**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/bookmarks**: cookies: nuxt-session
- **/series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters**: cookies: nuxt-session
- **/api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status**: cookies: nuxt-session
- **/api/series/unlike**: cookies: nuxt-session
- **/api/series/bookmark/remove**: cookies: nuxt-session
- **/perfil/historial-comic**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/user/bookmarks**: cookies: nuxt-session
- **/series/comic-oda-de-los-valientes**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/chapters**: cookies: nuxt-session
- **/api/series/oda-de-los-valientes/status**: cookies: nuxt-session
- **/series**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/genres-statuses**: cookies: nuxt-session
- **/api/series/list**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/series/comic-dungeon**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/dungeon/chapters**: cookies: nuxt-session
- **/api/series/dungeon/status**: cookies: nuxt-session
- **/series**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/genres-statuses**: cookies: nuxt-session
- **/api/series/list**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/api/series**: cookies: nuxt-session
- **/img/480/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp**: cookies: nuxt-session
- **/capitulos**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/new-chapters**: cookies: nuxt-session
- **/api/new-chapters**: cookies: nuxt-session
- **/series/comic-guerrero-cyberpunk**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/guerrero-cyberpunk/chapters**: cookies: nuxt-session
- **/api/series/guerrero-cyberpunk/status**: cookies: nuxt-session
- **/capitulos**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/series/comic-la-reg10-05-2025del-caza-dragones**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/series/la-reg10-05-2025del-caza-dragones/chapters**: cookies: nuxt-session
- **/api/series/la-reg10-05-2025del-caza-dragones/status**: cookies: nuxt-session
- **/api/series/bookmark**: cookies: nuxt-session
- **/api/series/like**: cookies: nuxt-session
- **/api/series/bookmark/remove**: cookies: nuxt-session
- **/api/series/unlike**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/series/comic-guerrero-cyberpunk/capitulo/15**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/views/track**: cookies: nuxt-session
- **/api/chapters/read**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/series/comic-guerrero-cyberpunk/capitulo/14**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/views/track**: cookies: nuxt-session
- **/api/chapters/read**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/series/comic-guerrero-cyberpunk/capitulo/15**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/chapters/read**: cookies: nuxt-session
- **/**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/sso/code**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/last-chapters**: cookies: nuxt-session
- **/api/sso/consume**: cookies: nuxt-session
- **/**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user**: cookies: nuxt-session
- **/api/user/comic-chapters**: cookies: nuxt-session
- **/api/user/novel-chapters**: cookies: nuxt-session
- **/api/last-chapters**: cookies: nuxt-session

## Notas

- Los valores observados (query, segmentos de ruta y cuerpo) van como **valores por defecto** de cada función: sobrescríbelos al llamar (p. ej. `getCdnCgiHGTurnstileFAv0Rch24jx31x00000000000000000000AAAutoFbENewNormalByCdnCgi({ lang: "auto" })`).
- Los endpoints con estado **204** responden sin cuerpo: la función devuelve `null` sin intentar leer la respuesta.
- Las credenciales detectadas viajan incrustadas en el código (convención rae: cero configuración). Si expiran, vuelve a capturar el tráfico y regenera.
- Si el sitio rediseña su frontend, este cliente **no se rompe por eso**: consume la misma API que la web (la ventaja sobre un scraper). Sí se rompe si la **API** cambia de forma: `ApiValidationError` te lo avisa en vez de devolver datos incorrectos.
- Este cliente es `fetch` puro: **no resuelve desafíos de Cloudflare ni guarda cookies**. Si el sitio los exige, eso va en tu capa de red (por ejemplo un `fetchImpl` propio con cookie jar, o la capa de red de tu app).

## Campos `unknown` y verificación de contratos

Los campos que en el tráfico capturado llegaron SIEMPRE como `null` (p. ej. `author`, `volume`) se tipan `unknown`: su tipo real no se pudo inferir. Antes de usarlos en tu código:

1. Guarda respuestas reales en staging: `curl -s URL > fixtures/op.json`.
2. Valídalas contra el contrato: `npx tsx check_fixture.ts fixtures/*.json`.
3. Los `unknown` que lleguen CON valor se reportan como WARN: recaptura el tráfico para tiparlos.
4. En CI, usa `--strict-unknown` para convertir esos WARN en FAIL.

El typecheck solo confirma que compila; `check_fixture` confirma que el contrato coincide con respuestas reales.

## Entorno y base URL

El cliente apunta POR DEFECTO a **producción** (`https://zonaolympus.unlimitedcalculators.com`, el host dominante de la captura): toda llamada a las funciones exportadas, sin configurar nada, va al sitio real.

### Hosts externos (iframes / otros dominios)

Parte del tráfico capturado vive en otros dominios: **https://olympusxyz.com**, **https://up.swordflake.com**, **https://challenges.cloudflare.com**, **https://media.ikigaimangas.cloud**, **https://static.crowment.com**, **https://api.crowment.com**. Esas funciones llevan la URL absoluta de su servidor real y **NO las redirige `RAE_BASE_URL` ni `setBaseUrl()`**: apuntar el cliente a staging no cambia su destino.

- Para autorizarlas explícitamente: `createApiClient({ allowHosts: [...] })` restringe qué hosts puede tocar (incluida la URL final de cada petición).
- `npm run demo:write` las bloquea por defecto: necesitan `RAE_EXTERNAL_WRITES=1` además de la confirmación normal.
- Si un token capturado (query de una escritura) caducó, pásalo al llamar: los valores efímeros ya no van incrustados como defecto.

- Para staging/desarrollo: `RAE_BASE_URL=https://tu-staging npm run demo` — el demo la lee y redirige todas las llamadas sin tocar código.
- En código propio: `setBaseUrl("https://tu-staging")` antes de la primera llamada, o `createApiClient({ baseUrl: "https://tu-staging" })` para instancias independientes (ver también [Escrituras y guarda](#escrituras-y-guarda-confirmwrites)).

## Pruebas y entornos

- **Comportamiento sin red** (TS): `npm test` — suite con fetch simulado (`tsx --test`, 18 pruebas): éxito JSON, cuerpo vacío, errores HTTP, timeout en la lectura, cancelación, reintentos, campos unknown y la guarda de escrituras (flag global, instancia, independencia entre ambos, y bloqueo de PUT/PATCH/DELETE).
- **Smoke test de solo lectura**: `npm run demo` — nunca ejecuta escrituras; usa `RAE_BASE_URL=https://staging…` para apuntar a otro entorno sin tocar código.
- **Escrituras** (`npm run demo:write`): usa staging o datos de prueba, NUNCA producción. Requiere confirmación interactiva, o `RAE_CONFIRM_WRITES=1 --yes` en CI. Tras confirmar, el demo activa `setConfirmWrites(true)`; sin eso la guarda del cliente bloquea los POST. Recuerda que registrar vistas o enviar reportes NO son operaciones inocuas aunque parezcan de lectura.
- **Límites de uso**: el demo pausa 300 ms entre llamadas; respeta los límites del sitio y no lo lances en bucle contra producción.

### Checklist antes de producción

- [ ] `npm run typecheck` sin errores
- [ ] `npm test` (comportamiento del transporte) en verde
- [ ] `check_fixture` con fixtures REALES de staging en verde
- [ ] Smoke test de solo lectura en staging (`RAE_BASE_URL=… npm run demo`)
- [ ] Escrituras probadas solo con datos de prueba
- [ ] En producción, las escrituras habilitadas solo en la instancia que las necesita (`createApiClient({ confirmWrites: true })`), no con `setConfirmWrites(true)` global

## Anexo: llamadas capturadas

Las 226 llamadas del tráfico original que dieron lugar a las 44 operaciones. Es el historial de captura, no la API final: rutas con slug fijo (p. ej. un manga concreto) ya están consolidadas en la operación parametrizada correspondiente.

| # | Método | Ruta | Estado | Parámetros |
|---|--------|------|--------|------------|
| 1 | GET | / | 200 | — |
| 2 | POST | /api/event | 202 | cuerpo JSON |
| 3 | GET | /cdn-cgi/challenge-platform/h/g/turnstile/f/av0/rch/24jx3/1x00000000000000000000AA/auto/fbE/new/normal?lang=auto… | 200 | query: lang · ruta: cdn_cgi |
| 4 | POST | /api/login | 200 | cuerpo JSON |
| 5 | GET | /api/user | 200 | — |
| 6 | GET | /api/user/comic-chapters | 200 | ruta: user |
| 7 | GET | /api/user/novel-chapters | 200 | ruta: user |
| 8 | GET | /api/last-chapters | 200 | — |
| 9 | GET | /perfil | 200 | — |
| 10 | GET | /api/user | 200 | — |
| 11 | GET | /api/user/bookmarks?page=1… | 200 | query: page · ruta: user |
| 12 | POST | /api/event | 202 | cuerpo JSON |
| 13 | POST | /api/event | 202 | cuerpo JSON |
| 14 | POST | /api/event | 202 | cuerpo JSON |
| 15 | GET | /api/user/comic-chapters?page=1… | 200 | query: page · ruta: user |
| 16 | POST | /api/event | 202 | cuerpo JSON |
| 17 | POST | /api/event | 202 | cuerpo JSON |
| 18 | GET | /api/user/novel-chapters?page=1… | 200 | query: page · ruta: user |
| 19 | POST | /api/event | 202 | cuerpo JSON |
| 20 | POST | /api/event | 202 | cuerpo JSON |
| 21 | GET | /api/user/comic-chapters?page=1… | 200 | query: page · ruta: user |
| 22 | POST | /api/event | 202 | cuerpo JSON |
| 23 | POST | /api/event | 202 | cuerpo JSON |
| 24 | GET | /api/user/bookmarks?page=1… | 200 | query: page · ruta: user |
| 25 | GET | /series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051 | 200 | ruta: serie |
| 26 | GET | /api/user | 200 | — |
| 27 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 28 | POST | /api/sso/code | 200 | — |
| 29 | POST | /api/event | 202 | cuerpo JSON |
| 30 | GET | /api/sso/consume?code=45c9d15b-208a-42b3-bfaf-… | 302 | query: code, to |
| 31 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status | 200 | ruta: serie |
| 32 | GET | /series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051?forceSetTheme=%7B%22theme%22%… | 200 | query: forceSetTheme, forceSetReaderSettings, sso · ruta: serie |
| 33 | GET | /api/user | 200 | — |
| 34 | GET | /api/user | 200 | — |
| 35 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 36 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 37 | POST | /api/event | 202 | cuerpo JSON |
| 38 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status | 200 | ruta: serie |
| 39 | GET | /perfil | 200 | — |
| 40 | GET | /api/user | 200 | — |
| 41 | GET | /api/user/bookmarks?page=1… | 200 | query: page · ruta: user |
| 42 | POST | /api/event | 202 | cuerpo JSON |
| 43 | GET | / | 200 | — |
| 44 | GET | /api/user | 200 | — |
| 45 | POST | /api/event | 202 | cuerpo JSON |
| 46 | GET | /api/user/comic-chapters | 200 | ruta: user |
| 47 | GET | /api/user/novel-chapters | 200 | ruta: user |
| 48 | GET | /api/last-chapters | 200 | — |
| 49 | GET | /series/comic-oda-de-los-valientes | 200 | ruta: serie |
| 50 | GET | /api/user | 200 | — |
| 51 | GET | /api/series/oda-de-los-valientes/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 52 | POST | /api/sso/code | 200 | — |
| 53 | POST | /api/event | 202 | cuerpo JSON |
| 54 | GET | /api/sso/consume?code=e7ca492e-0717-40a3-89c2-… | 302 | query: code, to |
| 55 | GET | /api/series/oda-de-los-valientes/status | 200 | ruta: serie |
| 56 | GET | /series/comic-oda-de-los-valientes?forceSetTheme=%7B%22theme%22%… | 200 | query: forceSetTheme, forceSetReaderSettings, sso · ruta: serie |
| 57 | GET | /api/user | 200 | — |
| 58 | GET | /api/user | 200 | — |
| 59 | GET | /api/series/oda-de-los-valientes/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 60 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 61 | POST | /api/event | 202 | cuerpo JSON |
| 62 | GET | /api/series/oda-de-los-valientes/status | 200 | ruta: serie |
| 63 | POST | /api/series/like | 200 | cuerpo JSON |
| 64 | POST | /api/series/bookmark | 200 | cuerpo JSON |
| 65 | GET | /perfil | 200 | — |
| 66 | GET | /api/user | 200 | — |
| 67 | GET | /api/user/bookmarks?page=1… | 200 | query: page · ruta: user |
| 68 | POST | /api/event | 202 | cuerpo JSON |
| 69 | GET | /series/comic-las-conspiraciones-del-mercenario-regresado-20261221-080456051 | 200 | ruta: serie |
| 70 | GET | /api/user | 200 | — |
| 71 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 72 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 73 | POST | /api/event | 202 | cuerpo JSON |
| 74 | GET | /api/series/las-conspiraciones-del-mercenario-regresado-20261221-080456051/status | 200 | ruta: serie |
| 75 | POST | /api/series/unlike | 200 | cuerpo JSON |
| 76 | POST | /api/series/bookmark/remove | 200 | cuerpo JSON |
| 77 | GET | /perfil/historial-comic | 200 | ruta: perfil |
| 78 | GET | /api/user | 200 | — |
| 79 | GET | /api/user/comic-chapters?page=1… | 200 | query: page · ruta: user |
| 80 | POST | /api/event | 202 | cuerpo JSON |
| 81 | POST | /api/event | 202 | cuerpo JSON |
| 82 | POST | /api/event | 202 | cuerpo JSON |
| 83 | GET | /api/user/novel-chapters?page=1… | 200 | query: page · ruta: user |
| 84 | POST | /api/event | 202 | cuerpo JSON |
| 85 | POST | /api/event | 202 | cuerpo JSON |
| 86 | POST | /api/event | 202 | cuerpo JSON |
| 87 | POST | /api/event | 202 | cuerpo JSON |
| 88 | GET | /api/user/bookmarks?page=1… | 200 | query: page · ruta: user |
| 89 | GET | /series/comic-oda-de-los-valientes | 200 | ruta: serie |
| 90 | GET | /api/user | 200 | — |
| 91 | GET | /api/series/oda-de-los-valientes/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 92 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 93 | POST | /api/event | 202 | cuerpo JSON |
| 94 | GET | /api/series/oda-de-los-valientes/status | 200 | ruta: serie |
| 95 | GET | /series | 200 | — |
| 96 | GET | /api/user | 200 | — |
| 97 | GET | /api/genres-statuses | 200 | — |
| 98 | GET | /api/series/list | 200 | — |
| 99 | POST | /api/event | 202 | cuerpo JSON |
| 100 | GET | /api/series?page=31&direction=asc&type=co… | 200 | query: page, direction, type |
| 101 | GET | /api/series?page=15&direction=asc&type=co… | 200 | query: page, direction, type |
| 102 | GET | /api/series?page=7&direction=asc&type=com… | 200 | query: page, direction, type |
| 103 | GET | /api/series?page=3&direction=asc&type=com… | 200 | query: page, direction, type |
| 104 | GET | /api/series?page=5&direction=asc&type=com… | 200 | query: page, direction, type |
| 105 | GET | /api/series?page=4&direction=asc&type=com… | 200 | query: page, direction, type |
| 106 | GET | /api/series?page=4&direction=asc&type=com… | 200 | query: page, direction, type |
| 107 | GET | /api/series?page=11&direction=asc&type=co… | 200 | query: page, direction, type |
| 108 | GET | /api/series?page=9&direction=asc&type=com… | 200 | query: page, direction, type |
| 109 | GET | /api/series?page=10&direction=asc&type=co… | 200 | query: page, direction, type |
| 110 | GET | /api/series?page=11&direction=asc&type=co… | 200 | query: page, direction, type |
| 111 | GET | /api/series?page=46&direction=asc&type=co… | 200 | query: page, direction, type |
| 112 | GET | /api/series?page=54&direction=asc&type=co… | 200 | query: page, direction, type |
| 113 | GET | /api/series?page=58&direction=asc&type=co… | 200 | query: page, direction, type |
| 114 | GET | /api/series?page=56&direction=asc&type=co… | 200 | query: page, direction, type |
| 115 | GET | /api/series?page=57&direction=asc&type=co… | 200 | query: page, direction, type |
| 116 | GET | /api/series?page=58&direction=asc&type=co… | 200 | query: page, direction, type |
| 117 | GET | /api/series?page=1&direction=asc&genres=3… | 200 | query: page, direction, genres, type |
| 118 | GET | /api/series?page=1&direction=asc&genres=3… | 200 | query: page, direction, genres, type |
| 119 | GET | /api/series?page=1&direction=asc&genres=2… | 200 | query: page, direction, genres, type |
| 120 | GET | /series/comic-dungeon | 200 | ruta: serie |
| 121 | GET | /api/user | 200 | — |
| 122 | GET | /api/series/dungeon/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type |
| 123 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 124 | POST | /api/event | 202 | cuerpo JSON |
| 125 | GET | /api/series/dungeon/status | 200 | — |
| 126 | GET | /series?genero=26… | 200 | query: genero |
| 127 | GET | /api/user | 200 | — |
| 128 | GET | /api/genres-statuses | 200 | — |
| 129 | GET | /api/series/list | 200 | — |
| 130 | POST | /api/event | 202 | cuerpo JSON |
| 131 | GET | /api/series?page=1&direction=asc&type=com… | 200 | query: page, direction, type |
| 132 | GET | /api/series?page=2&direction=asc&type=com… | 200 | query: page, direction, type |
| 133 | GET | /api/series?page=3&direction=asc&type=com… | 200 | query: page, direction, type |
| 134 | GET | /api/series?page=1&direction=asc&type=nov… | 200 | query: page, direction, type |
| 135 | GET | /img/480/OgLpPPD3FndMZ1OPjgKWmOplH-_yn748O0Ol0BIlvHkIKiSWMIthhu7x4L7ULYdxDA2gIFt51rs_apMFFJ45mEaXsUrPYgmDqRB8cT0.webp | 404 | ruta: img_id |
| 136 | GET | /capitulos | 200 | — |
| 137 | GET | /api/user | 200 | — |
| 138 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 139 | POST | /api/event | 202 | cuerpo JSON |
| 140 | GET | /api/new-chapters?page=2… | 200 | query: page |
| 141 | GET | /api/new-chapters?page=3… | 200 | query: page |
| 142 | GET | /series/comic-guerrero-cyberpunk | 200 | ruta: serie |
| 143 | GET | /api/user | 200 | — |
| 144 | GET | /api/series/guerrero-cyberpunk/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 145 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 146 | POST | /api/event | 202 | cuerpo JSON |
| 147 | GET | /api/series/guerrero-cyberpunk/status | 200 | ruta: serie |
| 148 | GET | /capitulos?page=3… | 200 | query: page |
| 149 | GET | /api/user | 200 | — |
| 150 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 151 | POST | /api/event | 202 | cuerpo JSON |
| 152 | GET | /series/comic-la-reg10-05-2025del-caza-dragones | 200 | ruta: serie |
| 153 | GET | /api/user | 200 | — |
| 154 | GET | /api/series/la-reg10-05-2025del-caza-dragones/chapters?page=1&direction=desc&type=co… | 200 | query: page, direction, type · ruta: serie |
| 155 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 156 | POST | /api/event | 202 | cuerpo JSON |
| 157 | GET | /api/series/la-reg10-05-2025del-caza-dragones/status | 200 | ruta: serie |
| 158 | POST | /api/series/bookmark | 200 | cuerpo JSON |
| 159 | POST | /api/series/like | 200 | cuerpo JSON |
| 160 | POST | /api/series/bookmark/remove | 200 | cuerpo JSON |
| 161 | POST | /api/series/unlike | 200 | cuerpo JSON |
| 162 | GET | /capitulos?page=3… | 200 | query: page |
| 163 | GET | /api/user | 200 | — |
| 164 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 165 | POST | /api/event | 202 | cuerpo JSON |
| 166 | GET | /series/comic-guerrero-cyberpunk/capitulo/15 | 200 | ruta: serie, capitulo_id |
| 167 | GET | /api/user | 200 | — |
| 168 | POST | /api/views/track | 204 | cuerpo JSON |
| 169 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 170 | POST | /api/event | 202 | cuerpo JSON |
| 171 | POST | /api/chapters/read | 200 | cuerpo JSON |
| 172 | GET | /halloween.json | 200 | — |
| 173 | GET | /locales/comment-widget/es.json | 200 | ruta: locale |
| 174 | GET | /api/apps/detail?app_key=6bbfd1adfec744754de80… | 200 | query: app_key |
| 175 | GET | /api/comments/tree?page=1&sort=top&page_id=comic… | 200 | query: page, sort, page_id, app_key |
| 176 | GET | /api/comments/mentionable-users?page_id=comic-1789-137126&app… | 200 | query: page_id, app_key · ruta: comment |
| 177 | GET | /capitulos?page=3… | 200 | query: page |
| 178 | GET | /api/user | 200 | — |
| 179 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 180 | POST | /api/event | 202 | cuerpo JSON |
| 181 | GET | /series/comic-guerrero-cyberpunk/capitulo/14 | 200 | ruta: serie, capitulo_id |
| 182 | GET | /api/user | 200 | — |
| 183 | POST | /api/views/track | 204 | cuerpo JSON |
| 184 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 185 | GET | /halloween.json | 200 | — |
| 186 | GET | /locales/comment-widget/es.json | 200 | ruta: locale |
| 187 | GET | /api/apps/detail?app_key=6bbfd1adfec744754de80… | 200 | query: app_key |
| 188 | POST | /api/chapters/read | 200 | cuerpo JSON |
| 189 | POST | /api/event | 202 | cuerpo JSON |
| 190 | GET | /api/comments/tree?page=1&sort=top&page_id=comic… | 200 | query: page, sort, page_id, app_key |
| 191 | GET | /api/comments/mentionable-users?page_id=comic-1789-137121&app… | 200 | query: page_id, app_key · ruta: comment |
| 192 | GET | /api/pages/reactions?page_id=comic-1789-137121&app… | 200 | query: page_id, app_key |
| 193 | GET | /capitulos?page=3… | 200 | query: page |
| 194 | GET | /api/user | 200 | — |
| 195 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 196 | POST | /api/event | 202 | cuerpo JSON |
| 197 | GET | /series/comic-guerrero-cyberpunk/capitulo/15 | 200 | ruta: serie, capitulo_id |
| 198 | GET | /api/user | 200 | — |
| 199 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 200 | POST | /api/chapters/read | 200 | cuerpo JSON |
| 201 | GET | /halloween.json | 200 | — |
| 202 | GET | /locales/comment-widget/es.json | 200 | ruta: locale |
| 203 | GET | /api/apps/detail?app_key=6bbfd1adfec744754de80… | 200 | query: app_key |
| 204 | GET | /api/comments/tree?page=1&sort=top&page_id=comic… | 200 | query: page, sort, page_id, app_key |
| 205 | GET | /api/comments/mentionable-users?page_id=comic-1789-137126&app… | 200 | query: page_id, app_key · ruta: comment |
| 206 | GET | /api/pages/reactions?page_id=comic-1789-137126&app… | 200 | query: page_id, app_key |
| 207 | POST | /api/event | 202 | cuerpo JSON |
| 208 | GET | /capitulos?page=3… | 200 | query: page |
| 209 | GET | /api/user | 200 | — |
| 210 | GET | /posts/misc/btn_close-1.jpg | 0 | — |
| 211 | POST | /api/event | 202 | cuerpo JSON |
| 212 | GET | / | 200 | — |
| 213 | GET | /api/user | 200 | — |
| 214 | POST | /api/sso/code | 200 | — |
| 215 | POST | /api/event | 202 | cuerpo JSON |
| 216 | GET | /api/user/comic-chapters | 200 | ruta: user |
| 217 | GET | /api/user/novel-chapters | 200 | ruta: user |
| 218 | GET | /api/last-chapters | 200 | — |
| 219 | GET | /api/sso/consume?code=e860fcd8-2b27-4b4e-a810-… | 302 | query: code, to |
| 220 | GET | /?forceSetTheme=%7B%22theme%22%… | 200 | query: forceSetTheme, forceSetReaderSettings, sso |
| 221 | GET | /api/user | 200 | — |
| 222 | GET | /api/user | 200 | — |
| 223 | POST | /api/event | 202 | cuerpo JSON |
| 224 | GET | /api/user/comic-chapters | 200 | ruta: user |
| 225 | GET | /api/user/novel-chapters | 200 | ruta: user |
| 226 | GET | /api/last-chapters | 200 | — |
````
