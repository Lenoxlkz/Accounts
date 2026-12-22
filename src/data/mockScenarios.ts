import type {
  ClassifierScenario,
  EndpointSpec,
  SimAccount,
  WorkbenchState,
} from '../types/workbench';

export const STORAGE_KEY = 'kino_manga_accounts_workbench_v1';

export function createSampleAccount(slot: 1 | 2): SimAccount {
  const now = new Date().toISOString();
  if (slot === 1) {
    return {
      id: 'acc_olympus_main',
      siteId: 'olympusscan',
      displayName: 'Lectura principal',
      status: 'connected',
      lastValidatedAt: now,
      lastErrorCode: null,
      hasPrivateSession: true,
      cookieHosts: ['olympusxyz.com', 'zonaolympus.unlimitedcalculators.com'],
      library: [
        {
          id: 4102,
          slug: 'el-lector-omnisciente',
          title: 'El lector omnisciente',
          type: 'comic',
          coverUrl: 'https://media.ikigaimangas.cloud/covers/4102.webp',
          updatedAt: '2026-12-21T18:20:00Z',
          bookmarked: true,
        },
        {
          id: 5831,
          slug: 'solo-leveling-ragnarok',
          title: 'Solo Leveling: Ragnarok',
          type: 'comic',
          coverUrl: 'https://media.ikigaimangas.cloud/covers/5831.webp',
          updatedAt: '2026-12-20T14:05:00Z',
          bookmarked: true,
        },
        {
          id: 7290,
          slug: 'torre-del-retorno',
          title: 'Torre del retorno',
          type: 'novel',
          coverUrl: 'https://media.ikigaimangas.cloud/covers/7290.webp',
          updatedAt: '2026-12-19T22:10:00Z',
          bookmarked: true,
        },
      ],
      history: [
        {
          chapterId: 90124,
          seriesId: 4102,
          seriesSlug: 'el-lector-omnisciente',
          seriesTitle: 'El lector omnisciente',
          chapterName: 'Capítulo 234',
          type: 'comic',
          readAt: '2026-12-21T19:45:00Z',
          markedRead: true,
        },
        {
          chapterId: 88310,
          seriesId: 5831,
          seriesSlug: 'solo-leveling-ragnarok',
          seriesTitle: 'Solo Leveling: Ragnarok',
          chapterName: 'Capítulo 41',
          type: 'comic',
          readAt: '2026-12-20T15:10:00Z',
          markedRead: false,
        },
      ],
    };
  }

  return {
    id: 'acc_olympus_alt',
    siteId: 'olympusscan',
    displayName: 'Cuenta secundaria',
    status: 'connected',
    lastValidatedAt: now,
    lastErrorCode: null,
    hasPrivateSession: true,
    cookieHosts: ['olympusxyz.com', 'zonaolympus.unlimitedcalculators.com'],
    library: [
      {
        id: 6340,
        slug: 'espada-del-eclipse',
        title: 'Espada del eclipse',
        type: 'comic',
        coverUrl: 'https://media.ikigaimangas.cloud/covers/6340.webp',
        updatedAt: '2026-12-21T11:30:00Z',
        bookmarked: true,
      },
      {
        id: 8115,
        slug: 'cronicas-del-archipielago',
        title: 'Crónicas del archipiélago',
        type: 'novel',
        coverUrl: 'https://media.ikigaimangas.cloud/covers/8115.webp',
        updatedAt: '2026-12-18T09:15:00Z',
        bookmarked: true,
      },
    ],
    history: [
      {
        chapterId: 77401,
        seriesId: 6340,
        seriesSlug: 'espada-del-eclipse',
        seriesTitle: 'Espada del eclipse',
        chapterName: 'Capítulo 18',
        type: 'comic',
        readAt: '2026-12-21T12:00:00Z',
        markedRead: true,
      },
    ],
  };
}

export function createInitialWorkbenchState(): WorkbenchState {
  return {
    accounts: [],
    auditLog: [
      {
        id: 'init_1',
        timestamp: new Date().toLocaleTimeString('es-CO', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        action: 'Inicio',
        target: 'olympusscan',
        result: 'Adaptador cargado con almacenamiento separado en este aparato.',
        kind: 'info',
      },
    ],
    device: 'phone',
    locale: 'es',
  };
}

export const OLYMPUS_ENDPOINTS: EndpointSpec[] = [
  {
    id: 'series_catalog',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series?page=1&direction=asc&type=comic',
    purpose: 'Catálogo completo paginado por tipo (comic/novel) y género, con portadas /img/240/.',
    auth: 'Pública',
    liveCheck: 'HTTP 200 (61 págs.) verificado en vivo',
  },
  {
    id: 'new_chapters',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/new-chapters?page=1',
    purpose: 'Novedades y capítulos recientes mostrados en la pestaña Inicio.',
    auth: 'Pública',
    liveCheck: 'HTTP 200 JSON verificado en vivo',
  },
  {
    id: 'series_list',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series/list',
    purpose: 'Índice ligero para búsqueda local instantánea por título (se limpia al cambiar de sitio).',
    auth: 'Pública',
    liveCheck: 'HTTP 200 JSON verificado en vivo',
  },
  {
    id: 'genres',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/genres-statuses',
    purpose: 'Lista real de géneros y estados para filtrar el catálogo en el sheet de géneros.',
    auth: 'Pública',
    liveCheck: 'HTTP 200 (36 géneros) verificado',
  },
  {
    id: 'series_chapters',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series/{slug}/chapters?page=1&direction=desc',
    purpose: 'Capítulos paginados de cualquier serie con marca read_by_auth.',
    auth: 'Opcional',
    liveCheck: 'HTTP 200 JSON verificado en vivo',
  },
  {
    id: 'series_status',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series/{slug}/status',
    purpose: 'Consulta si la serie está en favoritos o tiene Me gusta en la cuenta activa.',
    auth: 'Opcional',
    liveCheck: 'HTTP 200 JSON verificado',
  },
  {
    id: 'user',
    method: 'GET',
    host: 'olympusxyz.com',
    path: '/api/user',
    purpose: 'Valida la sesión actual y obtiene solo el nombre visible (rechaza invitados).',
    auth: 'Requerida',
    liveCheck: 'HTTP 401 JSON de Nuxt sin sesión',
  },
  {
    id: 'sso_code',
    method: 'POST',
    host: 'olympusxyz.com',
    path: '/api/sso/code',
    purpose: 'Genera código corto para transferir la sesión al dominio de lectura.',
    auth: 'Requerida',
    liveCheck: 'Corregido a POST según captura',
  },
  {
    id: 'sso_consume',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/sso/consume?code=...&to=/',
    purpose: 'Aísla las cookies del dominio de lectura dentro de session_v1:<id>.',
    auth: 'Requerida',
    liveCheck: 'Parsea set-cookie aislado',
  },
  {
    id: 'bookmarks',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/user/bookmarks',
    purpose: 'Series favoritas de la cuenta activa; cada una abre su ficha y capítulos.',
    auth: 'Requerida',
    liveCheck: 'Paginado y saneado',
  },
  {
    id: 'history',
    method: 'GET',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/user/comic-chapters · /novel-chapters',
    purpose: 'Historial real de capítulos leídos de cómics y novelas de la cuenta activa.',
    auth: 'Requerida',
    liveCheck: 'HTTP 401 sin sesión en ambos hosts verificado',
  },
  {
    id: 'mark_read',
    method: 'POST',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/chapters/read',
    purpose: 'Marca un capítulo como leído enviando { chapter_id, type }.',
    auth: 'Requerida',
    liveCheck: 'Sin reintento en POST',
  },
  {
    id: 'toggle_bookmark',
    method: 'POST',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series/bookmark · /bookmark/remove',
    purpose: 'Agrega o quita una serie de favoritos enviando { id, type }.',
    auth: 'Requerida',
    liveCheck: 'Solo desde acción del usuario',
  },
  {
    id: 'toggle_like',
    method: 'POST',
    host: 'zonaolympus.unlimitedcalculators.com',
    path: '/api/series/like · /unlike',
    purpose: 'Activa o quita Me gusta ({ id, type }); Kino sincroniza la pestaña Me gusta por cuenta (el sitio no ofrece GET de lista).',
    auth: 'Requerida',
    liveCheck: 'Verificado en /_nuxt/MSRnpP9a.js',
  },
];

export const DECLARED_HOSTS = [
  {
    host: 'olympusxyz.com',
    reason: 'Inicio de sesión principal, validación /api/user y código SSO.',
  },
  {
    host: 'zonaolympus.unlimitedcalculators.com',
    reason: 'API de favoritos, historial, progreso y consumo SSO.',
  },
  {
    host: 'challenges.cloudflare.com',
    reason: 'Desafíos Turnstile dentro de la ventana web real de Kino.',
  },
  {
    host: 'media.ikigaimangas.cloud',
    reason: 'Portadas de series devueltas por el catálogo de favoritos.',
  },
];

export const EXCLUDED_HOSTS = [
  {
    host: 'up.swordflake.com',
    reason: 'Telemetría y analítica del sitio; el plugin no la necesita.',
  },
  {
    host: '*.crowment.com',
    reason: 'Sistema externo de comentarios; innecesario para gestionar cuentas.',
  },
];

export const CLASSIFIER_SCENARIOS: ClassifierScenario[] = [
  {
    id: 'ok_profile',
    label: '200 perfil válido',
    httpStatus: 200,
    headers: 'content-type: application/json',
    bodyPreview: '{"id": 8412, "username": "lectura_principal", "guest": false}',
    resultingStatus: 'connected',
    errorCode: null,
    actionButton: 'Abrir biblioteca',
    explanation: 'Sesión confirmada. Se guarda solo displayName en accounts_index_v1 y la sesión queda aislada en session_v1:<id>.',
    keepsSession: true,
  },
  {
    id: 'ok_guest',
    label: '200 invitado',
    httpStatus: 200,
    headers: 'content-type: application/json',
    bodyPreview: '{"id": null, "username": "Invitado", "guest": true}',
    resultingStatus: 'needs_login',
    errorCode: 'guest_session',
    actionButton: 'Iniciar sesión otra vez',
    explanation: 'El adaptador rechaza respuestas sin usuario real para no marcar falsamente una cookie de invitado como cuenta conectada.',
    keepsSession: false,
  },
  {
    id: 'nuxt_401',
    label: '401 Nuxt JSON',
    httpStatus: 401,
    headers: 'content-type: application/json; x-powered-by: Nuxt',
    bodyPreview: '{"error": true, "statusCode": 401, "statusMessage": "Server Error", "message": "Unauthorized"}',
    resultingStatus: 'needs_login',
    errorCode: 'auth_required',
    actionButton: 'Iniciar sesión otra vez',
    explanation: 'Respuesta real comprobada en vivo. La sesión caducó o fue cerrada; el plugin pide volver a entrar en la ventana real.',
    keepsSession: false,
  },
  {
    id: 'cf_403',
    label: '403 cf-mitigated',
    httpStatus: 403,
    headers: 'server: cloudflare; cf-mitigated: challenge',
    bodyPreview: '<!doctype html><title>Just a moment...</title><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>',
    resultingStatus: 'needs_verification',
    errorCode: 'cloudflare_challenge',
    actionButton: 'Verificar',
    explanation: 'No pide repetir contraseña. Conserva la sesión guardada y abre la ventana web únicamente para completar la verificación.',
    keepsSession: true,
  },
  {
    id: 'rate_429',
    label: '429 límite temporal',
    httpStatus: 429,
    headers: 'retry-after: 3; content-type: application/json',
    bodyPreview: '{"statusCode": 429, "message": "Too Many Requests"}',
    resultingStatus: 'site_error',
    errorCode: 'rate_limited',
    actionButton: 'Reintentar',
    explanation: 'Respeta un espaciado de 40 ms y reintenta solo lecturas GET seguras. No toca la sesión privada.',
    keepsSession: true,
  },
  {
    id: 'site_502',
    label: '502 caída del sitio',
    httpStatus: 502,
    headers: 'server: cloudflare; content-type: text/html',
    bodyPreview: '<html><body>502 Bad Gateway</body></html>',
    resultingStatus: 'site_error',
    errorCode: 'site_unavailable',
    actionButton: 'Reintentar',
    explanation: 'Error del servidor ajeno a tu cuenta. Conserva intacta la sesión en session_v1:<id> para no obligarte a iniciar sesión otra vez.',
    keepsSession: true,
  },
];

export const SDK_VALIDATION_CHECKS = [
  {
    command: 'node sdk/validate.mjs .',
    summary: 'Kino aceptaría este plugin (apiVersion 20, v0.3.3, contrastes > 5:1, sin errores ni avisos críticos).',
    result: 'Aprobado',
  },
  {
    command: 'node sdk/run.mjs . screen',
    summary: 'AppBar.mergeWithKinoBar aceptado en celular y cero nodos descartados.',
    result: 'Aprobado',
  },
  {
    command: 'node sdk/run.mjs . screen --device tv',
    summary: 'AppBar.mergeWithKinoBar aceptado en TV, aviso experimental presente y cero nodos descartados.',
    result: 'Aprobado',
  },
  {
    command: 'node --test ./kino-plugin/test/plugin.test.mjs',
    summary: '8 de 8 pruebas en verde: historial real comic/novel-chapters, pestaña Me gusta, screenEvent real, login, SSO, paginación y TV.',
    result: '8 / 8',
  },
];
