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

  const connRes = await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone", state: openRes.state });
  assert.equal(typeof connRes.state.errorText, "string");
  assert.equal(connRes.state.errorText.length > 0, true);
  // Intento fallido no crea cuentas duplicadas.
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 0);
});

test("envía cookies:false + Cookie en mayúscula + User-Agent, cosecha SSO vía kino.cookies y evita duplicados", async () => {
  const seenFetch = [];
  const { store, jarCookies } = installKinoMock({
    fetchHandler: async (url, opts) => {
      seenFetch.push({ url, opts });
      const cookie = (opts.headers && (opts.headers.Cookie || opts.headers.cookie)) || "";
      if (url.endsWith("/api/sso/code")) {
        const code = cookie.includes("sess_alpha") ? "code_alpha" : "code_beta";
        return jsonResp(200, { code });
      }
      if (url.includes("/api/sso/consume")) {
        // Simula comportamiento real de Kino: set-cookie no viene en res.headers, vive en kino.cookies.
        assert.equal(opts.cookies, true);
        const sess = url.includes("code_alpha") ? "sso_alpha" : "sso_beta";
        jarCookies.set("zonaolympus.unlimitedcalculators.com|nuxt-session", sess);
        return textResp(200, "ok");
      }
      if (url.endsWith("/api/user")) {
        assert.equal(opts.cookies, false, "validateSession debe enviar cookies:false para aislar la cuenta");
        assert.equal(Boolean(opts.headers && opts.headers.Cookie), true, "Debe enviar Cookie en mayúscula");
        assert.equal(Boolean(opts.headers && opts.headers["User-Agent"].includes("Chrome/")), true);
        if (cookie.includes("sess_alpha") || cookie.includes("sso_alpha")) return jsonResp(200, { id: 101, username: "LectorAlfa" });
        if (cookie.includes("sess_beta") || cookie.includes("sso_beta")) return jsonResp(200, { id: 202, username: "LectorBeta" });
        return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      }
      if (url.includes("/api/user/bookmarks")) {
        const title = cookie.includes("sso_alpha") || cookie.includes("sess_alpha") ? "Obra de Alfa" : "Obra de Beta";
        return jsonResp(200, { data: [{ id: 10, slug: "obra", name: title, type: "comic" }] });
      }
      if (url.includes("/api/genres-statuses")) return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
      if (url.includes("/api/series?")) {
        return jsonResp(200, {
          data: { series: { current_page: 1, last_page: 1, data: [{ id: 55, slug: "serie-libre", name: "Serie Libre", type: "comic" }] } },
        });
      }
      if (url.includes("/api/series/serie-libre/chapters")) {
        return jsonResp(200, { data: [{ id: 900, name: "1", published_at: "2026-12-20T00:00:00Z", read_by_auth: false }], meta: { current_page: 1, last_page: 1, total: 1 } });
      }
      if (url.includes("/api/series/serie-libre/status")) return jsonResp(200, { data: { bookmarked: false, liked: false } });
      if (url.includes("/series/comic-serie-libre")) {
        return textResp(200, "<html><head><meta name=\"description\" content=\"Sinopsis real\"></head><body></body></html>");
      }
      return jsonResp(200, { data: [] });
    },
  });

  // Cuenta legada bajo "zonaolympus" se migra automáticamente.
  store.set("accounts_index_v1", JSON.stringify([
    { id: "acc_legacy", siteId: "zonaolympus", displayName: "CuentaLegada", status: "connected" },
  ]));

  const plugin = await import("../../plugin.js?t=" + Date.now() + "b");
  const migrated = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(migrated[0].siteId, "olympusscan");
  store.delete("accounts_index_v1");

  // Un intento 401 NO debe crear cuenta duplicada y sí guarda diagnóstico sin secretos.
  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    return { status: "done", finalUrl: "https://olympusxyz.com/", cookies: { "nuxt-session": "guest_secret_value" } };
  };
  const failRes = await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 0);
  assert.equal(failRes.state.errorText.includes("guest_secret_value"), false);
  const diagDlg = await plugin.screenEvent({ name: "open_diag" }, { lang: "es", device: "phone", state: failRes.state });
  assert.equal(diagDlg.dialog.body.includes("nuxt-session"), true);
  assert.equal(diagDlg.dialog.body.includes("guest_secret_value"), false);
  assert.equal(diagDlg.dialog.body.includes("HTTP 401"), true);

  // Conectar dos cuentas válidas.
  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    return { status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_alpha" } };
  };
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });
  // Repetir con la misma cuenta actualiza en lugar de duplicar.
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({})).length, 1);
  // El jar compartido de Kino quedó vacío tras cosechar SSO.
  assert.equal(jarCookies.size, 0);

  globalThis.kino.visualBrowser.open = async (opts) => {
    assertValidVisualBrowserOptions(opts);
    return { status: "done", finalUrl: "https://olympusxyz.com/perfil", cookies: { "nuxt-session": "sess_beta" } };
  };
  await plugin.screenEvent({ name: "connect_account", arg: "olympusscan" }, { lang: "es", device: "phone" });

  const accounts = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].displayName, "LectorAlfa");
  assert.equal(accounts[1].displayName, "LectorBeta");

  const dumped = JSON.stringify(accounts);
  assert.equal(dumped.includes("sess_alpha"), false);
  assert.equal(dumped.includes("sso_alpha"), false);

  const libA = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[0].id, page: 1 });
  const libB = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[1].id, page: 1 });
  assert.equal(libA[0].title, "Obra de Alfa");
  assert.equal(libB[0].title, "Obra de Beta");

  // Abrir catálogo, serie y tocar Leer: debe permanecer en la serie y mostrar diálogo para ventana web.
  const catAns = await plugin.screenEvent({ name: "nav_tab", arg: "site" }, { lang: "es", device: "phone" });
  const serAns = await plugin.screenEvent({ name: "open_series", arg: "comic:55" }, { lang: "es", device: "phone", state: catAns.state });
  assert.equal(serAns.state.route, "series");
  const fetchCountBeforeRead = seenFetch.length;
  const chDlg = await plugin.screenEvent({ name: "open_chapter", arg: "900|1" }, { lang: "es", device: "phone", state: serAns.state });
  assert.equal(chDlg.state.route, "series");
  assert.equal(Boolean(chDlg.dialog), true);
  assert.equal(chDlg.dialog.buttons.some((b) => b.event === "open_chapter_browser"), true);
  assert.equal(seenFetch.length, fetchCountBeforeRead, "open_chapter no debe descargar HTML del capítulo");

  let openedChapterUrl = "";
  globalThis.kino.visualBrowser.open = async (opts) => {
    openedChapterUrl = opts.url;
    return { status: "closed" };
  };
  await plugin.screenEvent({ name: "open_chapter_browser", arg: "900|1" }, { lang: "es", device: "phone", state: chDlg.state });
  assert.equal(openedChapterUrl.includes("/capitulo/1"), true);

  // switch_site normaliza zonaolympus a olympusscan y conserva cookies.
  const beforeSessA = store.get("session_v1:" + accounts[0].id);
  const swAns = await plugin.screenEvent({ name: "switch_site", arg: "zonaolympus" }, { lang: "es", device: "phone", state: serAns.state });
  assert.equal(swAns.state.activeSiteId, "olympusscan");
  assert.equal(swAns.state.route, "tabs");
  assert.equal(swAns.state.selectedSeries, null);
  assert.equal(store.get("session_v1:" + accounts[0].id), beforeSessA);

  await plugin.screenEvent({ name: "do_delete", arg: accounts[0].id }, { lang: "es", device: "phone", state: swAns.state });
  assert.equal(store.has("session_v1:" + accounts[0].id), false);
});

test("paginación muestra 'Cargar más contenido' y cambia a 'No hay más que mostrar' al agotarse", async () => {
  installKinoMock({
    fetchHandler: async (url) => {
      if (url.includes("/api/genres-statuses")) return jsonResp(200, { genres: [{ id: 1, name: "Acción" }] });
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
  assert.equal(tree1.includes("Cargar más contenido"), true);

  const cat2 = await plugin.screenEvent({ name: "load_more_catalog" }, { lang: "es", device: "phone", state: cat1.state });
  const tree2 = JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: cat2.state }));
  assert.equal(tree2.includes("Obra Dos"), true);
  assert.equal(tree2.includes("No hay más que mostrar"), true);

  const ser1 = await plugin.screenEvent({ name: "open_series", arg: "comic:1" }, { lang: "es", device: "phone", state: cat2.state });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser1.state })).includes("Cargar más contenido"), true);
  const ser2 = await plugin.screenEvent({ name: "load_more_chapters" }, { lang: "es", device: "phone", state: ser1.state });
  assert.equal(JSON.stringify(await plugin.screen({ lang: "es", device: "phone", state: ser2.state })).includes("No hay más que mostrar"), true);
});

test("separa 401 de Nuxt (needs_login), desafío Cloudflare (needs_verification) y 502 (site_error)", async () => {
  let mode = "ok";
  installKinoMock({
    visualResult: {
      status: "done",
      finalUrl: "https://olympusxyz.com/perfil",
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
