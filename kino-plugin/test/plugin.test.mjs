import test from "node:test";
import assert from "node:assert/strict";

const COOKIE_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

function assertValidVisualBrowserOptions(opts) {
  assert.equal(typeof opts, "object");
  assert.equal(opts.url.startsWith("https://"), true);
  assert.equal(opts.url.includes("/login"), false, "olympusxyz.com/login devuelve 404");
  assert.equal("clearCookies" in opts, false, "clearCookies no es una opción válida en Kino");
  if (opts.collect && opts.collect.cookies !== undefined) {
    assert.equal(Array.isArray(opts.collect.cookies), true);
    for (const name of opts.collect.cookies) {
      assert.equal(COOKIE_NAME_RE.test(name), true, `Nombre de cookie inválido: ${name}`);
    }
  }
}

function installKinoMock({ lang = "es", device = "phone", visualOpen = null, visualResult = null, fetchHandler = null } = {}) {
  const store = new Map();
  globalThis.kino = {
    lang,
    device,
    sleep: async () => {},
    storage: {
      get: async (k) => (store.has(k) ? store.get(k) : null),
      set: async (k, v) => { store.set(k, v); },
      remove: async (k) => { store.delete(k); },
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
        return jsonResp(200, {
          data: {
            series: {
              current_page: 1,
              last_page: 1,
              data: [{ id: 11, name: "Serie Catálogo", slug: "serie-catalogo", cover: "/img/240/b.webp", type: "comic", chapter_count: 12 }],
            },
          },
        });
      }
      return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
    }),
    error: (code, userMessage) => Object.assign(new Error(userMessage || code), { code, userMessage }),
  };
  return store;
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

test("pantalla inicial usa Tab Bar, AppBar compacta con sitio unificado y maneja fallo de visualBrowser sin colgarse", async () => {
  installKinoMock({
    visualOpen: async (opts) => {
      assertValidVisualBrowserOptions(opts);
      const err = new Error("WebView no disponible");
      err.code = "unavailable";
      throw err;
    },
  });
  const plugin = await import("../../plugin.js?t=" + Date.now() + "a");
  const openRes = await plugin.screenEvent({ name: "open" }, { lang: "es", device: "phone" });
  const tree = await plugin.screen({ lang: "es", device: "phone", state: openRes.state });
  assert.equal(tree.type, "scaffold");
  assert.equal(tree.appBar.mergeWithKinoBar, true);
  assert.equal(tree.appBar.dense, true);
  assert.equal(tree.appBar.leading.onTap.go.close, true);
  assert.equal(tree.bottomNavigationBar.type, "navigationBar");
  assert.equal(tree.bottomNavigationBar.items.length, 3);
  assert.equal(JSON.stringify(tree).includes("nuxt-session"), false);

  const dlgRes = await plugin.screenEvent({ name: "open_site_switcher" }, { lang: "es", device: "phone", state: openRes.state });
  assert.equal(Boolean(dlgRes.dialog), true);
  assert.equal(dlgRes.dialog.buttons.length, 1);
  assert.equal(dlgRes.dialog.buttons[0].arg, "olympusscan");

  // Si visualBrowser lanza unavailable, no se crashea ni congela y devuelve mensaje claro.
  const connRes = await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone", state: openRes.state });
  assert.equal(typeof connRes.state.errorText, "string");
  assert.equal(connRes.state.errorText.length > 0, true);
});

test("conecta dos cuentas aisladas en olympusscan unificado, migra zonaolympus y conserva cookies al limpiar vista", async () => {
  const store = installKinoMock({
    fetchHandler: async (url, opts) => {
      const cookie = (opts.headers && opts.headers.cookie) || "";
      if (url.endsWith("/api/sso/code")) {
        const code = cookie.includes("sess_alpha") ? "code_alpha" : "code_beta";
        return jsonResp(200, { code });
      }
      if (url.includes("/api/sso/consume")) {
        const sess = url.includes("code_alpha") ? "sess_alpha" : "sess_beta";
        return textResp(200, "ok", { "set-cookie": "nuxt-session=" + sess + "; Path=/; HttpOnly" });
      }
      if (url.endsWith("/api/user")) {
        if (cookie.includes("sess_alpha")) return jsonResp(200, { id: 101, username: "LectorAlfa" });
        if (cookie.includes("sess_beta")) return jsonResp(200, { id: 202, username: "LectorBeta" });
        return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      }
      if (url.includes("/api/user/bookmarks")) {
        const title = cookie.includes("sess_alpha") ? "Obra de Alfa" : "Obra de Beta";
        return jsonResp(200, { data: [{ id: 10, slug: "obra", name: title, type: "comic" }] });
      }
      if (url.includes("/api/genres-statuses")) {
        return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
      }
      if (url.includes("/api/series?")) {
        return jsonResp(200, {
          data: { series: { current_page: 1, last_page: 1, data: [{ id: 55, slug: "serie-libre", name: "Serie Libre", type: "comic" }] } },
        });
      }
      if (url.includes("/api/series/serie-libre/chapters")) {
        return jsonResp(200, { data: [{ id: 900, name: "1", published_at: "2026-12-20T00:00:00Z", read_by_auth: false }], meta: { current_page: 1, last_page: 1, total: 1 } });
      }
      if (url.includes("/api/series/serie-libre/status")) {
        return jsonResp(200, { data: { bookmarked: false, liked: false } });
      }
      if (url.includes("/series/comic-serie-libre")) {
        return textResp(200, "<html><head><meta name=\"description\" content=\"Sinopsis real\"></head><body></body></html>");
      }
      return jsonResp(200, { data: [] });
    },
  });

  // Simular cuenta legada bajo "zonaolympus" para probar migración transparente.
  store.set("accounts_index_v1", JSON.stringify([
    { id: "acc_legacy", siteId: "zonaolympus", displayName: "CuentaLegada", status: "connected" },
  ]));

  const plugin = await import("../../plugin.js?t=" + Date.now() + "b");
  const migrated = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(migrated[0].siteId, "olympusscan");

  // Limpiar cuenta legada para probar conexión de dos cuentas nuevas con formato real de Kino ({ name: value }).
  store.delete("accounts_index_v1");

  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    assert.equal(opts.url, "https://olympusxyz.com/");
    assert.deepEqual(opts.collect.cookies, ["nuxt-session", "cf_clearance", "__cf_bm"]);
    return { status: "done", cookies: { "nuxt-session": "sess_alpha" } };
  };
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });

  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    return { status: "done", cookies: { "nuxt-session": "sess_beta" } };
  };
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });

  const accounts = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].siteId, "olympusscan");
  assert.equal(accounts[1].siteId, "olympusscan");
  assert.equal(accounts[0].displayName, "LectorAlfa");
  assert.equal(accounts[1].displayName, "LectorBeta");

  // La puerta nunca expone cookies.
  const dumped = JSON.stringify(accounts);
  assert.equal(dumped.includes("sess_alpha"), false);
  assert.equal(dumped.includes("sess_beta"), false);

  const libA = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[0].id, page: 1 });
  const libB = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[1].id, page: 1 });
  assert.equal(libA[0].title, "Obra de Alfa");
  assert.equal(libB[0].title, "Obra de Beta");

  // Abrir catálogo y entrar a una serie.
  const catAns = await plugin.screenEvent({ name: "nav_tab", arg: "site" }, { lang: "es", device: "phone" });
  const serAns = await plugin.screenEvent({ name: "open_series", arg: "comic:55" }, { lang: "es", device: "phone", state: catAns.state });
  assert.equal(serAns.state.route, "series");
  assert.equal(serAns.state.selectedSeries.title, "Serie Libre");

  // switch_site con el antiguo id "zonaolympus" normaliza a "olympusscan", limpia vista y conserva cookies.
  const beforeSessA = store.get("session_v1:" + accounts[0].id);
  const swAns = await plugin.screenEvent({ name: "switch_site", arg: "zonaolympus" }, { lang: "es", device: "phone", state: serAns.state });
  assert.equal(swAns.state.activeSiteId, "olympusscan");
  assert.equal(swAns.state.route, "tabs");
  assert.equal(swAns.state.selectedSeries, null);
  assert.equal(swAns.state.searchQuery, "");
  assert.equal(store.get("session_v1:" + accounts[0].id), beforeSessA);

  // Borrar cuenta sí elimina su sesión privada.
  await plugin.screenEvent({ name: "do_delete", arg: accounts[0].id }, { lang: "es", device: "phone", state: swAns.state });
  assert.equal(store.has("session_v1:" + accounts[0].id), false);
});

test("paginación muestra 'Cargar más contenido' y cambia a 'No hay más que mostrar' al agotarse", async () => {
  installKinoMock({
    fetchHandler: async (url) => {
      if (url.includes("/api/genres-statuses")) {
        return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
      }
      if (url.includes("/api/series?") && url.includes("page=1")) {
        return jsonResp(200, {
          data: { series: { current_page: 1, last_page: 2, data: [{ id: 1, slug: "uno", name: "Obra Uno", type: "comic" }] } },
        });
      }
      if (url.includes("/api/series?") && url.includes("page=2")) {
        return jsonResp(200, {
          data: { series: { current_page: 2, last_page: 2, data: [{ id: 2, slug: "dos", name: "Obra Dos", type: "comic" }] } },
        });
      }
      if (url.includes("/api/series/uno/chapters") && url.includes("page=1")) {
        return jsonResp(200, {
          data: [{ id: 101, name: "2", published_at: "2026-12-20", read_by_auth: false }],
          meta: { current_page: 1, last_page: 2, total: 2 },
        });
      }
      if (url.includes("/api/series/uno/chapters") && url.includes("page=2")) {
        return jsonResp(200, {
          data: [{ id: 100, name: "1", published_at: "2026-12-19", read_by_auth: false }],
          meta: { current_page: 2, last_page: 2, total: 2 },
        });
      }
      if (url.includes("/status")) return jsonResp(200, { data: { bookmarked: false, liked: false } });
      return jsonResp(200, { data: [] });
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "c");
  const cat1 = await plugin.screenEvent({ name: "nav_tab", arg: "site" }, { lang: "es", device: "phone" });
  const tree1 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: cat1.state }));
  assert.equal(tree1.includes("Obra Uno"), true);
  assert.equal(tree1.includes("Cargar más contenido"), true);

  const cat2 = await plugin.screenEvent({ name: "load_more_catalog" }, { lang: "es", device: "phone", state: cat1.state });
  const tree2 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: cat2.state }));
  assert.equal(tree2.includes("Obra Uno"), true);
  assert.equal(tree2.includes("Obra Dos"), true);
  assert.equal(tree2.includes("No hay más que mostrar"), true);

  const ser1 = await plugin.screenEvent({ name: "open_series", arg: "comic:1" }, { lang: "es", device: "phone", state: cat2.state });
  const serTree1 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser1.state }));
  assert.equal(serTree1.includes("Cargar más contenido"), true);

  const ser2 = await plugin.screenEvent({ name: "load_more_chapters" }, { lang: "es", device: "phone", state: ser1.state });
  const serTree2 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser2.state }));
  assert.equal(serTree2.includes("No hay más que mostrar"), true);
});

test("separa 401 de Nuxt (needs_login), desafío Cloudflare (needs_verification) y 502 (site_error)", async () => {
  let mode = "ok";
  installKinoMock({
    visualResult: {
      status: "done",
      cookies: { "nuxt-session": "sess_ok" },
    },
    fetchHandler: async () => {
      if (mode === "ok") return jsonResp(200, { id: 1, username: "ReaderOne" });
      if (mode === "cf") return textResp(403, "<html><title>Just a moment...</title>cdn-cgi/challenge-platform</html>", { "cf-mitigated": "challenge" });
      if (mode === "401") return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      return textResp(502, "Bad Gateway");
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "d");
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });
  const [acc] = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(acc.status, "connected");

  mode = "cf";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_verification");

  mode = "401";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_login");

  mode = "502";
  await plugin.screenEvent({ name: "revalidate_account", arg: acc.id }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "site_error");
});

test("en inglés responde en en-US y en TV dibuja aviso experimental", async () => {
  installKinoMock({ lang: "en-US", device: "tv" });
  const plugin = await import("../../plugin.js?t=" + Date.now() + "e");
  const openRes = await plugin.screenEvent({ name: "open" }, { lang: "en-US", device: "tv" });
  const tree = await plugin.screen({ lang: "en-US", device: "tv", state: openRes.state });
  assert.equal(tree.appBar.title, "Home");
  assert.equal(JSON.stringify(tree).includes("experimental"), true);
});
