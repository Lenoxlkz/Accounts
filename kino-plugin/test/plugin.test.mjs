import test from "node:test";
import assert from "node:assert/strict";

const COOKIE_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

function assertValidVisualBrowserOptions(opts) {
  assert.equal(typeof opts, "object");
  assert.equal(opts.url.startsWith("https://"), true);
  assert.equal(opts.url.includes("/login"), false, "olympusxyz.com/login devuelve 404");
  assert.equal("clearCookies" in opts, false, "clearCookies no es una opción válida en Kino");
  if (opts.doneWhen) {
    assert.equal(
      Array.isArray(opts.doneWhen.cookies) && opts.doneWhen.cookies.includes("nuxt-session"),
      false,
      "nuxt-session se emite sin iniciar sesión; no debe usarse en doneWhen"
    );
  }
  if (opts.collect && opts.collect.cookies !== undefined) {
    assert.equal(Array.isArray(opts.collect.cookies), true);
    for (const name of opts.collect.cookies) {
      assert.equal(COOKIE_NAME_RE.test(name), true, `Nombre de cookie inválido: ${name}`);
    }
  }
}

function installKinoMock({ lang = "es", device = "phone", visualOpen = null, visualResult = null, fetchHandler = null } = {}) {
  const store = new Map();
  const jarCookies = new Map();
  globalThis.kino = {
    lang,
    device,
    sleep: async () => {},
    storage: {
      get: async (k) => (store.has(k) ? store.get(k) : null),
      set: async (k, v) => { store.set(k, v); },
      remove: async (k) => { store.delete(k); },
    },
    cookies: {
      get: (url, name) => {
        const host = new URL(url).hostname;
        return jarCookies.get(host + "|" + name) || null;
      },
      clear: () => { jarCookies.clear(); },
    },
    visualBrowser: {
      available: true,
      open: visualOpen || (async (opts) => {
        assertValidVisualBrowserOptions(opts);
        return visualResult;
      }),
    },
    fetch: fetchHandler || (async (url) => {
      if (url.includes("/api/new-chapters")) {
        return jsonResp(200, {
          current_page: 1,
          last_page: 1,
          data: [{ id: 10, name: "Obra Reciente", slug: "obra-reciente", cover: "/img/240/a.webp", type: "comic" }],
        });
      }
      if (url.includes("/api/genres-statuses")) {
        return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
      }
      if (url.includes("/api/series?")) {
        const isNovel = url.includes("type=novel");
        return jsonResp(200, {
          data: {
            series: {
              current_page: 1,
              last_page: 1,
              data: [
                isNovel
                  ? { id: 22, name: "Novela Catálogo", slug: "novela-catalogo", cover: "/img/240/n.webp", type: "novel", chapter_count: 8 }
                  : { id: 11, name: "Serie Catálogo", slug: "serie-catalogo", cover: "/img/240/b.webp", type: "comic", chapter_count: 12 },
              ],
            },
          },
        });
      }
      return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
    }),
    error: (code, userMessage) => Object.assign(new Error(userMessage || code), { code, userMessage }),
  };
  return { store, jarCookies };
}

function jsonResp(status, data, headers = {}) {
  return {
    status,
    headers: Object.assign({ "content-type": "application/json", server: "cloudflare" }, headers),
    text: async () => JSON.stringify(data),
  };
}

function textResp(status, text, headers = {}) {
  return {
    status,
    headers: Object.assign({ "content-type": "text/html", server: "cloudflare" }, headers),
    text: async () => text,
  };
}

test("pantalla inicial usa Tab Bar, AppBar compacta y screenEvent con un solo argumento (contrato real de Kino)", async () => {
  installKinoMock({
    visualOpen: async (opts) => {
      assertValidVisualBrowserOptions(opts);
      const err = new Error("WebView no disponible");
      err.code = "unavailable";
      throw err;
    },
  });
  const plugin = await import("../../plugin.js?t=" + Date.now() + "a");
  const openRes = await plugin.screenEvent({ name: "open", state: {}, lang: "es", device: "phone" });
  const tree = await plugin.screen({ lang: "es", device: "phone", state: openRes.state });
  assert.equal(tree.type, "scaffold");
  assert.equal(tree.appBar.mergeWithKinoBar, true);
  assert.equal(tree.appBar.dense, true);
  assert.equal(tree.appBar.leading.onTap.go.close, true);
  assert.equal(tree.bottomNavigationBar.type, "navigationBar");
  assert.equal(tree.bottomNavigationBar.items.length, 3);
  assert.equal(JSON.stringify(tree).includes("nuxt-session"), false);

  const dlgRes = await plugin.screenEvent({ name: "open_site_switcher", state: openRes.state, lang: "es", device: "phone" });
  assert.equal(Boolean(dlgRes.dialog), true);
  assert.equal(dlgRes.dialog.buttons.length, 1);
  assert.equal(dlgRes.dialog.buttons[0].arg, "olympusscan");

  const connRes = await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { ...openRes.state, tab: "settings" }, lang: "es", device: "phone" });
  assert.equal(connRes.state.tab, "settings", "No debe expulsar a Inicio cuando visualBrowser falla");
  assert.equal(typeof connRes.state.errorText, "string");
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 0);
});

test("pasar a Novelas y tocar Leer conservan el estado real cuando Kino llama screenEvent(event)", async () => {
  installKinoMock({
    fetchHandler: async (url) => {
      if (url.includes("/api/genres-statuses")) return jsonResp(200, { genres: [{ id: 1, name: "Fantasía" }] });
      if (url.includes("/api/series?") && url.includes("type=comic")) {
        return jsonResp(200, { data: { series: { current_page: 1, last_page: 1, data: [{ id: 1, slug: "c1", name: "Cómic Uno", type: "comic" }] } } });
      }
      if (url.includes("/api/series?") && url.includes("type=novel")) {
        return jsonResp(200, { data: { series: { current_page: 1, last_page: 1, data: [{ id: 2, slug: "n1", name: "Novela Uno", type: "novel" }] } } });
      }
      if (url.includes("/api/series/n1/chapters")) {
        return jsonResp(200, { data: [{ id: 50, name: "1", published_at: "2026-12-20", read_by_auth: false }], meta: { current_page: 1, last_page: 1, total: 1 } });
      }
      if (url.includes("/status")) return jsonResp(200, { data: { bookmarked: false, liked: false } });
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "b");
  const s0 = await plugin.screenEvent({ name: "open", state: {}, lang: "es", device: "phone" });
  const s1 = await plugin.screenEvent({ name: "nav_tab", value: "site", state: s0.state, lang: "es", device: "phone" });
  assert.equal(s1.state.tab, "site");
  assert.equal(s1.state.catalogType, "comic");

  // Cambio a Novelas usando exactamente UN argumento como Kino real:
  const s2 = await plugin.screenEvent({ name: "set_catalog_type", arg: "novel", state: s1.state, lang: "es", device: "phone" });
  assert.equal(s2.state.tab, "site", "No debe regresar a Inicio al pulsar Novelas");
  assert.equal(s2.state.catalogType, "novel");
  const novelTree = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: s2.state }));
  assert.equal(novelTree.includes("Novela Uno"), true);

  // Abrir serie y pulsar Leer: debe permanecer en la serie y mostrar el diálogo de ventana web.
  const s3 = await plugin.screenEvent({ name: "open_series", arg: "novel:2", state: s2.state, lang: "es", device: "phone" });
  assert.equal(s3.state.route, "series");
  const s4 = await plugin.screenEvent({ name: "open_chapter", arg: "50|1", state: s3.state, lang: "es", device: "phone" });
  assert.equal(s4.state.route, "series", "No debe regresar a Inicio al pulsar Leer");
  assert.equal(s4.state.selectedSeries.slug, "n1");
  assert.equal(s4.dialog.buttons.some((b) => b.event === "open_chapter_browser"), true);
});

test("acepta la respuesta real { data: { name } } de olympusxyz.com/api/user (sin exigir id), cosecha SSO y evita duplicados", async () => {
  const { store, jarCookies } = installKinoMock({
    fetchHandler: async (url, opts) => {
      const cookie = (opts.headers && (opts.headers.Cookie || opts.headers.cookie)) || "";
      if (url.endsWith("/api/sso/code")) {
        return jsonResp(200, { code: cookie.includes("sess_alpha") ? "code_alpha" : "code_beta" });
      }
      if (url.includes("/api/sso/consume")) {
        assert.equal(opts.cookies, true);
        jarCookies.set("zonaolympus.unlimitedcalculators.com|nuxt-session", url.includes("code_alpha") ? "sso_alpha" : "sso_beta");
        return textResp(200, "ok");
      }
      if (url.endsWith("/api/user")) {
        assert.equal(opts.cookies, false);
        assert.equal(Boolean(opts.headers && opts.headers.Cookie), true);
        // Respuesta real de OlympusScan (sin campo `id` obligatorio):
        if (cookie.includes("sess_alpha") || cookie.includes("sso_alpha")) return jsonResp(200, { data: { name: "LectorAlfa" } });
        if (cookie.includes("sess_beta") || cookie.includes("sso_beta")) return jsonResp(200, { data: { name: "LectorBeta" } });
        // Respuesta vacía sin sesión (no autenticado):
        return jsonResp(200, { data: null });
      }
      if (url.includes("/api/user/bookmarks")) {
        return jsonResp(200, { data: [{ id: 10, slug: "obra", name: cookie.includes("sso_alpha") ? "Obra de Alfa" : "Obra de Beta", type: "comic" }] });
      }
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "c");

  // Un intento con { data: null } NO debe crear tarjeta duplicada y registra diagnóstico seguro.
  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    return { status: "done", finalUrl: "https://olympusxyz.com/", cookies: { "nuxt-session": "guest_secret" } };
  };
  const failRes = await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 0);
  const diag = await plugin.screenEvent({ name: "open_diag", state: failRes.state, lang: "es", device: "phone" });
  assert.equal(diag.dialog.body.includes("nuxt-session"), true);
  assert.equal(diag.dialog.body.includes("guest_secret"), false);
  assert.equal(diag.dialog.body.includes("invitado"), true);

  // Conectar dos cuentas válidas { data: { name } }.
  globalThis.kino.visualBrowser.open = async () => ({ status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_alpha" } });
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 1);
  assert.equal(jarCookies.size, 0);

  globalThis.kino.visualBrowser.open = async () => ({ status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_beta" } });
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });

  const accounts = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].displayName, "LectorAlfa");
  assert.equal(accounts[1].displayName, "LectorBeta");

  const libA = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[0].id, page: 1 });
  const libB = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[1].id, page: 1 });
  assert.equal(libA[0].title, "Obra de Alfa");
  assert.equal(libB[0].title, "Obra de Beta");

  await plugin.screenEvent({ name: "do_delete", arg: accounts[0].id, state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal(store.has("session_v1:" + accounts[0].id), false);
});

test("paginación muestra 'Cargar más contenido' y cambia a 'No hay más que mostrar' al agotarse", async () => {
  installKinoMock({
    fetchHandler: async (url) => {
      if (url.includes("/api/genres-statuses")) return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
      if (url.includes("/api/series?") && url.includes("page=1")) {
        return jsonResp(200, { data: { series: { current_page: 1, last_page: 2, data: [{ id: 1, slug: "uno", name: "Obra Uno", type: "comic" }] } } });
      }
      if (url.includes("/api/series?") && url.includes("page=2")) {
        return jsonResp(200, { data: { series: { current_page: 2, last_page: 2, data: [{ id: 2, slug: "dos", name: "Obra Dos", type: "comic" }] } } });
      }
      if (url.includes("/api/series/uno/chapters") && url.includes("page=1")) {
        return jsonResp(200, { data: [{ id: 101, name: "2", published_at: "2026-12-20", read_by_auth: false }], meta: { current_page: 1, last_page: 2, total: 2 } });
      }
      if (url.includes("/api/series/uno/chapters") && url.includes("page=2")) {
        return jsonResp(200, { data: [{ id: 100, name: "1", published_at: "2026-12-19", read_by_auth: false }], meta: { current_page: 2, last_page: 2, total: 2 } });
      }
      if (url.includes("/status")) return jsonResp(200, { data: { bookmarked: false, liked: false } });
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "d");
  const cat1 = await plugin.screenEvent({ name: "nav_tab", value: "site", state: {}, lang: "es", device: "phone" });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: cat1.state })).includes("Cargar más contenido"), true);
  const cat2 = await plugin.screenEvent({ name: "load_more_catalog", state: cat1.state, lang: "es", device: "phone" });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: cat2.state })).includes("No hay más que mostrar"), true);
  const ser1 = await plugin.screenEvent({ name: "open_series", arg: "comic:1", state: cat2.state, lang: "es", device: "phone" });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser1.state })).includes("Cargar más contenido"), true);
  const ser2 = await plugin.screenEvent({ name: "load_more_chapters", state: ser1.state, lang: "es", device: "phone" });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser2.state })).includes("No hay más que mostrar"), true);
});

test("separa 401 de Nuxt (needs_login), desafío Cloudflare (needs_verification) y 502 (site_error)", async () => {
  let mode = "ok";
  installKinoMock({
    visualResult: { status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_ok" } },
    fetchHandler: async () => {
      if (mode === "ok") return jsonResp(200, { data: { name: "ReaderOne" } });
      if (mode === "cf") return textResp(403, "<html><title>Just a moment...</title>cdn-cgi/challenge-platform</html>", { "cf-mitigated": "challenge" });
      if (mode === "401") return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      return textResp(502, "Bad Gateway");
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "e");
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  const [acc] = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(acc.status, "connected");

  mode = "cf";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id, state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_verification");

  mode = "401";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id, state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_login");

  mode = "502";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id, state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "site_error");
});

test("en inglés responde en en-US y en TV dibuja aviso experimental", async () => {
  installKinoMock({ lang: "en-US", device: "tv" });
  const plugin = await import("../../plugin.js?t=" + Date.now() + "f");
  const openRes = await plugin.screenEvent({ name: "open", state: {}, lang: "en-US", device: "tv" });
  const tree = await plugin.screen({ lang: "en-US", device: "tv", state: openRes.state });
  assert.equal(tree.appBar.title, "Home");
  assert.equal(JSON.stringify(tree).includes("experimental"), true);
});

test("historial consulta comic-chapters y novel-chapters reales (no last-chapters) y muestra capítulos marcados como leídos", async () => {
  const seenUrls = [];
  installKinoMock({
    visualResult: { status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_hist" } },
    fetchHandler: async (url) => {
      seenUrls.push(url);
      if (url.endsWith("/api/user")) return jsonResp(200, { data: { name: "LectorHist" } });
      if (url.endsWith("/api/sso/code")) return jsonResp(200, { code: null });
      if (url.includes("/api/user/comic-chapters")) {
        return jsonResp(200, {
          data: [
            {
              id: 301,
              name: "42",
              comic_id: 10,
              comic_name: "Cómic Leído",
              comic_slug: "comic-leido",
              comic_cover: "/img/240/c.webp",
              created_at: "2026-12-20T10:00:00Z",
            },
          ],
          meta: { current_page: 1, last_page: 1 },
        });
      }
      if (url.includes("/api/user/novel-chapters")) {
        return jsonResp(200, {
          data: [
            {
              id: 402,
              name: "12",
              novel_id: 20,
              novel_name: "Novela Leída",
              novel_slug: "novela-leida",
              novel_cover: "/img/240/n.webp",
              created_at: "2026-12-21T15:30:00Z",
            },
          ],
          meta: { current_page: 1, last_page: 1 },
        });
      }
      if (url.includes("/api/last-chapters")) {
        assert.fail("El historial no debe consultar /api/last-chapters");
      }
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "g");
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  const histRes = await plugin.screenEvent({
    name: "change_site_tab",
    arg: "history",
    state: { tab: "site", siteTab: "catalog", activeSiteId: "olympusscan", route: "tabs" },
    lang: "es",
    device: "phone",
  });
  const tree = await plugin.screen({ lang: "es", device: "phone", state: histRes.state });
  const serialized = JSON.stringify(tree);

  assert.equal(seenUrls.some((u) => u.includes("/api/user/comic-chapters?page=1")), true);
  assert.equal(seenUrls.some((u) => u.includes("/api/user/novel-chapters?page=1")), true);
  assert.equal(seenUrls.some((u) => u.includes("/api/last-chapters")), false);
  assert.equal(serialized.includes("Novela Leída"), true);
  assert.equal(serialized.includes("Cómic Leído"), true);
  // Orden más reciente primero: Novela (2026-12-21) antes que Cómic (2026-12-20)
  assert.equal(serialized.indexOf("Novela Leída") < serialized.indexOf("Cómic Leído"), true);

  // Protocolo también devuelve ambos tipos por defecto
  const [acc] = await plugin.proto_mangaAccounts_listAccounts({});
  const protoHist = await plugin.proto_mangaAccounts_getHistory({ accountId: acc.id, page: 1 });
  assert.equal(protoHist.length, 2);
  assert.equal(protoHist[0].type, "novel");
  assert.equal(protoHist[1].type, "comic");
});

test("pestaña Me gusta aparece después de Favoritos, sincroniza toggle_series_like y status.liked y se limpia al borrar la cuenta", async () => {
  let remoteLiked = true;
  const { store } = installKinoMock({
    visualResult: { status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_like" } },
    fetchHandler: async (url, opts) => {
      if (url.endsWith("/api/user")) return jsonResp(200, { data: { name: "LectorLike" } });
      if (url.endsWith("/api/sso/code")) return jsonResp(200, { code: null });
      if (url.includes("/api/series/obra-querida/status")) {
        return jsonResp(200, { data: { bookmarked: false, liked: remoteLiked } });
      }
      if (url.includes("/api/series/obra-querida/chapters")) {
        return jsonResp(200, { data: [{ id: 88, name: "1", published_at: "2026-12-20", read_by_auth: false }], meta: { current_page: 1, last_page: 1, total: 1 } });
      }
      if (url.includes("/api/series/like")) {
        assert.equal(opts.method, "POST");
        remoteLiked = true;
        return jsonResp(200, { ok: true });
      }
      if (url.includes("/api/series/unlike")) {
        assert.equal(opts.method, "POST");
        remoteLiked = false;
        return jsonResp(200, { ok: true });
      }
      if (url.includes("/api/series?")) {
        return jsonResp(200, { data: { series: { current_page: 1, last_page: 1, data: [{ id: 77, slug: "obra-querida", name: "Obra Querida", type: "comic" }] } } });
      }
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "h");
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan", state: { tab: "settings" }, lang: "es", device: "phone" });
  const [acc] = await plugin.proto_mangaAccounts_listAccounts({});

  // Abrir catálogo y verificar orden exacto de subpestañas: Catálogo, Favoritos, Me gusta, Historial
  const sCat = await plugin.screenEvent({ name: "nav_tab", value: "site", state: {}, lang: "es", device: "phone" });
  const catTree = await plugin.screen({ lang: "es", device: "phone", state: sCat.state });
  const tabsNode = catTree.body.children[0].children.find((n) => n.type === "tabs");
  assert.deepEqual(
    tabsNode.tabs.map((t) => t.value),
    ["catalog", "bookmarks", "likes", "history"]
  );
  assert.equal(tabsNode.tabs[2].label, "Me gusta");

  // Abrir serie con liked=true -> debe sincronizarse automáticamente en Me gusta
  const sSeries = await plugin.screenEvent({ name: "open_series", arg: "comic:77", state: sCat.state, lang: "es", device: "phone" });
  const sLikes1 = await plugin.screenEvent({ name: "change_site_tab", arg: "likes", state: { ...sSeries.state, route: "tabs", tab: "site" }, lang: "es", device: "phone" });
  const likesTree1 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: sLikes1.state }));
  assert.equal(likesTree1.includes("Obra Querida"), true);
  assert.equal(likesTree1.includes("No hay más que mostrar"), true);

  // Quitar Me gusta desde la ficha -> debe desaparecer de Me gusta
  const sSeries2 = await plugin.screenEvent({ name: "open_series", arg: "comic:77", state: sLikes1.state, lang: "es", device: "phone" });
  await plugin.screenEvent({ name: "toggle_series_like", state: sSeries2.state, lang: "es", device: "phone" });
  const sLikes2 = await plugin.screenEvent({ name: "change_site_tab", arg: "likes", state: { ...sSeries2.state, route: "tabs", tab: "site" }, lang: "es", device: "phone" });
  const likesTree2 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: sLikes2.state }));
  assert.equal(likesTree2.includes("Sin Me gusta aún"), true);

  // Borrar la cuenta limpia también likes_v1
  await plugin.screenEvent({ name: "do_delete", arg: acc.id, state: { tab: "settings" }, lang: "es", device: "phone" });
  assert.equal(store.has("likes_v1:olympusscan:" + acc.id), false);
});

