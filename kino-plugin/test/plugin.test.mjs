import test from "node:test";
import assert from "node:assert/strict";

// Mock minimal de la API global `kino` del sandbox de QuickJS (sin red).
function installKinoMock({ lang = "es", device = "phone", visualResult = null, fetchHandler = null } = {}) {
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
      open: async () => visualResult,
    },
    fetch: fetchHandler || (async () => ({
      status: 401,
      headers: { server: "cloudflare" },
      text: async () => JSON.stringify({ error: true, statusCode: 401, message: "Unauthorized" }),
    })),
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

test("pantalla inicial usa AppBar compacta y no muestra secretos", async () => {
  installKinoMock();
  const plugin = await import("../../plugin.js?t=" + Date.now() + "a");
  const openRes = await plugin.screenEvent({ name: "open" }, { lang: "es", device: "phone" });
  const tree = await plugin.screen({ lang: "es", device: "phone", state: openRes.state });
  assert.equal(tree.type, "scaffold");
  assert.equal(tree.appBar.mergeWithKinoBar, true);
  assert.equal(tree.appBar.dense, true);
  assert.equal(tree.appBar.leading.onTap.go.close, true);
  assert.equal(JSON.stringify(tree).includes("nuxt-session"), false);
});

test("conecta dos cuentas aisladas del mismo sitio sin mezclar cookies ni exponerlas en la puerta", async () => {
  const seenCookies = [];
  const store = installKinoMock({
    fetchHandler: async (url, opts) => {
      const cookie = opts.headers.cookie || "";
      seenCookies.push({ url, cookie });
      if (url.endsWith("/api/sso/code")) {
        const code = cookie.includes("sess_alpha") ? "code_alpha" : "code_beta";
        return jsonResp(200, { code });
      }
      if (url.includes("/api/sso/consume")) {
        const sess = url.includes("code_alpha") ? "sess_alpha" : "sess_beta";
        return textResp(200, "ok", { "set-cookie": "nuxt-session=" + sess + "; Path=/; HttpOnly" });
      }
      if (url.endsWith("/api/user")) {
        if (url.includes("zonaolympus") && !cookie.includes("nuxt-session")) {
          return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
        }
        if (cookie.includes("sess_alpha")) return jsonResp(200, { id: 101, username: "LectorAlfa" });
        if (cookie.includes("sess_beta")) return jsonResp(200, { id: 202, username: "LectorBeta" });
        return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      }
      if (url.includes("/api/user/bookmarks")) {
        const title = cookie.includes("sess_alpha") ? "Obra de Alfa" : cookie.includes("sess_beta") ? "Obra de Beta" : "Desconocida";
        return jsonResp(200, { data: [{ id: 10, slug: "obra", name: title, type: "comic" }] });
      }
      return jsonResp(404, {});
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "b");

  globalThis.kino.visualBrowser.open = async () => ({
    status: "done",
    cookies: [{ name: "nuxt-session", value: "sess_alpha", domain: ".olympusxyz.com" }],
  });
  await plugin.screenEvent({ name: "connect_account", args: { siteId: "olympusscan" } }, { lang: "es", device: "phone" });

  globalThis.kino.visualBrowser.open = async () => ({
    status: "done",
    cookies: [{ name: "nuxt-session", value: "sess_beta", domain: ".olympusxyz.com" }],
  });
  await plugin.screenEvent({ name: "connect_account", args: { siteId: "olympusscan" } }, { lang: "es", device: "phone" });

  const accounts = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].displayName, "LectorAlfa");
  assert.equal(accounts[1].displayName, "LectorBeta");

  // La puerta nunca devuelve cookies ni tokens.
  const serializedAccounts = JSON.stringify(accounts);
  assert.equal(serializedAccounts.includes("sess_alpha"), false);
  assert.equal(serializedAccounts.includes("sess_beta"), false);

  const libA = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[0].id, page: 1 });
  const libB = await plugin.proto_mangaAccounts_getLibrary({ accountId: accounts[1].id, page: 1 });
  assert.equal(libA[0].title, "Obra de Alfa");
  assert.equal(libB[0].title, "Obra de Beta");

  // Borrar la primera cuenta elimina su sesión privada.
  await plugin.screenEvent({ name: "do_delete", args: { accountId: accounts[0].id } }, { lang: "es", device: "phone" });
  const remaining = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(remaining.length, 1);
  assert.equal(store.has("session_v1:" + accounts[0].id), false);
});

test("separa 401 de Nuxt (needs_login), desafío Cloudflare (needs_verification) y 502 (site_error)", async () => {
  let mode = "ok";
  installKinoMock({
    visualResult: {
      status: "done",
      cookies: [{ name: "nuxt-session", value: "sess_ok", domain: "olympusxyz.com" }],
    },
    fetchHandler: async () => {
      if (mode === "ok") return jsonResp(200, { id: 1, username: "ReaderOne" });
      if (mode === "cf") return textResp(403, "<html><title>Just a moment...</title>cdn-cgi/challenge-platform</html>", { "cf-mitigated": "challenge" });
      if (mode === "401") return jsonResp(401, { error: true, statusCode: 401, message: "Unauthorized" });
      return textResp(502, "Bad Gateway");
    },
  });

  const plugin = await import("../../plugin.js?t=" + Date.now() + "c");
  await plugin.screenEvent({ name: "connect_account", args: { siteId: "olympusscan" } }, { lang: "es", device: "phone" });
  const [acc] = await plugin.proto_mangaAccounts_listAccounts({});
  assert.equal(acc.status, "connected");

  mode = "cf";
  await plugin.screenEvent({ name: "revalidate_account", args: { accountId: acc.id } }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_verification");

  mode = "401";
  await plugin.screenEvent({ name: "revalidate_account", args: { accountId: acc.id } }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "needs_login");

  mode = "502";
  await plugin.screenEvent({ name: "revalidate_account", args: { accountId: acc.id } }, { lang: "es", device: "phone" });
  assert.equal((await plugin.proto_mangaAccounts_listAccounts({}))[0].status, "site_error");
});

test("en inglés responde en en-US y en TV dibuja aviso experimental", async () => {
  installKinoMock({ lang: "en-US", device: "tv" });
  const plugin = await import("../../plugin.js?t=" + Date.now() + "d");
  const openRes = await plugin.screenEvent({ name: "open" }, { lang: "en-US", device: "tv" });
  const tree = await plugin.screen({ lang: "en-US", device: "tv", state: openRes.state });
  assert.equal(tree.appBar.title, "Manga Accounts");
  const dumped = JSON.stringify(tree);
  assert.equal(dumped.includes("experimental"), true);
});
