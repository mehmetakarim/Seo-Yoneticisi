import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createPinia } from "pinia";
import { createServer } from "vite";

const project = "https://catalog.example.test";
const workspace = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const product = (sku, name, quantity) => ({ sku, name, facts: { quantity, url: `https://store.example.test/${sku}` } });
let vite, connection, useStore;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)),
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: "silent",
  });
  connection = await vite.ssrLoadModule("/src/teamConnection.ts");
  ({ useStore } = await vite.ssrLoadModule("/src/store.ts"));
});

after(async () => { await vite?.close(); });

function fixture(t) {
  const remote = { revision: 4, products: [product("A", "İlk ad", 3)], beforeRevision: null, publish: null };
  let saved = { revision: remote.revision, products: structuredClone(remote.products) };
  const requests = [];
  const commands = [];
  const generationInputs = [];
  const client = createClient(project, "test-project-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      async fetch(input, init) {
        const url = new URL(String(input));
        assert.equal(url.origin, project);
        requests.push(url);
        if (url.pathname === "/functions/v1/team-catalog-refresh") {
          assert.equal(init.method, "POST");
          assert.deepEqual(JSON.parse(init.body), { workspace });
          assert.ok(remote.publish, "No publication expected");
          return remote.publish();
        }
        if (url.pathname === "/rest/v1/team_catalog_state") {
          const revision = remote.revision;
          await remote.beforeRevision?.();
          return Response.json([{ revision }]);
        }
        if (url.pathname === "/rest/v1/team_catalog") return Response.json(remote.products);
        if (url.pathname === "/rest/v1/workspace_members") return Response.json([{ role: "editor" }]);
        if (["/rest/v1/team_product_seo", "/rest/v1/team_seo_work_events"].includes(url.pathname)) {
          return Response.json([]);
        }
        assert.fail(`Unexpected request ${url.pathname}`);
      },
    },
  });
  const currentWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const currentNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    __TAURI_INTERNALS__: {
      async invoke(command, args) {
        commands.push(command);
        if (command === "team_cache") {
          assert.equal(JSON.parse(args.scope)[2], workspace);
          if (args.request.action === "pending" || args.request.action === "contacts") return [];
          if (args.request.key === "catalog") {
            if (args.request.action === "read") return saved;
            if (args.request.action === "write") saved = args.request.data;
          }
          return null;
        }
        if (command === "list_team_products") return args.products;
        if (command === "get_team_product") {
          return {
            sku: args.product.sku, name: args.product.name, quantity: args.product.facts.quantity,
            title: "Feed başlığı", draft_title: "Sunucudaki taslak", tech_source_text: "Sunucudaki teknik metin",
            seo_revision: 9,
          };
        }
        if (command === "suggest_eol_successor") {
          generationInputs.push(args);
          return { sku: "A", name: "İlk ad", url: "https://store.example.test/A" };
        }
        assert.fail(`Unexpected command ${command}`);
      },
    },
  } });
  t.after(() => {
    connection.teamSession.value = null;
    connection.teamClient.value = null;
    connection.teamWorkspace.value = "";
    connection.teamProject.value = "";
    connection.teamReachable.value = null;
    if (currentWindow) Object.defineProperty(globalThis, "window", currentWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (currentNavigator) Object.defineProperty(globalThis, "navigator", currentNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });
  connection.teamProject.value = project;
  connection.teamWorkspace.value = workspace;
  connection.teamSession.value = { user: { id: user } };
  connection.teamClient.value = client;
  connection.teamReachable.value = true;
  const store = useStore(createPinia());
  store.page = "products";
  store.allRows = structuredClone(remote.products);
  store.productCatalogRevision = 4;
  store.selectedSku = "A";
  store.detail = {
    sku: "A", name: "İlk ad", quantity: 3, draft_title: "Kaydedilmemiş meta",
    tech_source_text: "Kaydedilmemiş teknik metin", seo_revision: 2, team_catalog_revision: 4,
  };
  return { remote, requests, commands, generationInputs, store };
}

test("Gemini successor suggestions use the cached workspace products without Supabase", async (t) => {
  const { store, requests, generationInputs } = fixture(t);
  const url = "https://store.example.test/old";
  connection.teamReachable.value = false;
  await store.suggestSuccessor(url);
  assert.deepEqual(generationInputs, [{ url, sharedCatalog: [["A", "İlk ad", "https://store.example.test/A"]] }]);
  assert.deepEqual(requests, []);
  assert.equal(store.successors[url].sku, "A");
});

test("unchanged catalogue revision does not read rows or the SQLite cache", async (t) => {
  const { store, requests, commands } = fixture(t);
  await store.refreshOpenCatalog();
  assert.deepEqual(requests.map((url) => url.pathname), ["/rest/v1/team_catalog_state"]);
  assert.equal(requests[0].searchParams.get("select"), "revision");
  assert.equal(requests[0].searchParams.get("workspace_id"), `eq.${workspace}`);
  assert.deepEqual(commands, []);
});

test("changed catalogue refreshes feed fields without replacing the selected detail or its drafts", async (t) => {
  const { store, remote, requests } = fixture(t);
  const detail = store.detail;
  remote.revision = 5;
  remote.products = [product("A", "Güncel ad", 7), product("B", "Yeni ürün", 1)];

  await store.refreshOpenCatalog();

  assert.equal(store.productCatalogRevision, 5);
  assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A", "B"]);
  assert.equal(store.detail, detail);
  assert.equal(detail.name, "Güncel ad");
  assert.equal(detail.quantity, 7);
  assert.equal(detail.title, "Feed başlığı");
  assert.equal(detail.team_catalog_revision, 5);
  assert.equal(detail.draft_title, "Kaydedilmemiş meta");
  assert.equal(detail.tech_source_text, "Kaydedilmemiş teknik metin");
  assert.equal(detail.seo_revision, 2);
  assert.equal(requests.filter((url) => url.pathname === "/rest/v1/team_catalog").length, 1);
});

test("manual sync publishes from IdeaSoft, then loads the new revision without replacing the selected draft", async (t) => {
  const { store, remote, requests } = fixture(t);
  const selected = store.detail;
  remote.publish = () => {
    assert.equal(store.catalogSyncPhase, "source");
    remote.revision = 5;
    remote.products = [product("A", "Güncel ad", 7), product("B", "Yeni ürün", 1)];
    return Response.json({ revision: 5, products: 2 });
  };
  remote.beforeRevision = () => assert.equal(store.catalogSyncPhase, "apply");

  await store.sync();

  assert.equal(requests[0].pathname, "/functions/v1/team-catalog-refresh");
  assert.equal(requests.filter((url) => url.pathname === "/rest/v1/team_catalog").length, 1);
  assert.equal(store.productCatalogRevision, 5);
  assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A", "B"]);
  assert.equal(store.selectedSku, "A");
  assert.equal(store.detail, selected);
  assert.equal(selected.name, "Güncel ad");
  assert.equal(selected.quantity, 7);
  assert.equal(selected.draft_title, "Kaydedilmemiş meta");
  assert.equal(selected.tech_source_text, "Kaydedilmemiş teknik metin");
  assert.equal(selected.seo_revision, 2);
  assert.deepEqual(store.toasts.map(({ kind, text }) => [kind, text]), [["ok", "IdeaSoft kataloğu yenilendi · 2 etkin ürün"]]);
  assert.equal(store.catalogSyncPhase, null);
  assert.equal(store.syncing, false);
});

test("manual sync loads the shared catalogue when direct IdeaSoft refresh is unavailable in this installation", async (t) => {
  const configurations = [
    { name: "function not deployed", status: 404, body: { code: "NOT_FOUND", message: "Function not found" } },
    { name: "function not configured", status: 503, body: { error: "catalog_refresh_unconfigured" } },
  ];
  for (const { name, status, body } of configurations) {
    await t.test(name, async (testContext) => {
      const { store, remote, requests } = fixture(testContext);
      const selected = store.detail;
      remote.revision = 5;
      remote.products = [product("A", "Güncel ad", 7), product("B", "Yeni ürün", 1)];
      remote.publish = () => Response.json(body, { status });

      await store.sync();

      assert.equal(requests[0].pathname, "/functions/v1/team-catalog-refresh");
      assert.equal(requests.filter((url) => url.pathname === "/rest/v1/team_catalog").length, 1);
      assert.equal(store.productCatalogRevision, 5);
      assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A", "B"]);
      assert.equal(store.detail, selected);
      assert.equal(selected.name, "Güncel ad");
      assert.equal(selected.draft_title, "Kaydedilmemiş meta");
      assert.equal(store.toasts.length, 1);
      assert.equal(store.toasts[0].kind, "info");
      assert.match(store.toasts[0].text, /Supabase’den yüklendi.*IdeaSoft’tan doğrudan yenileme için sunucu kurulumu/);
    });
  }
});

test("manual sync distinguishes a concurrent publication from the setup fallback", async (t) => {
  const { store, remote } = fixture(t);
  remote.revision = 5;
  remote.products = [product("A", "Başka yenilemedeki ad", 6)];
  remote.publish = () => Response.json({ error: "catalog_revision_conflict" }, { status: 409 });

  await store.sync();

  assert.equal(store.productCatalogRevision, 5);
  assert.equal(store.toasts.length, 1);
  assert.equal(store.toasts[0].kind, "info");
  assert.match(store.toasts[0].text, /Başka bir yenileme tamamlandı/);
});

test("manual sync reads Supabase without submitting a second publication when the response is unreadable", async (t) => {
  const failures = [
    { name: "network or CORS error", publish() { throw new TypeError("Failed to fetch"); } },
    { name: "client timeout", publish() { throw new DOMException("The operation was aborted", "AbortError"); } },
    { name: "response with no HTTP status", publish: () => Response.error() },
  ];
  for (const { name, publish } of failures) {
    await t.test(name, async (testContext) => {
      const { store, remote, requests } = fixture(testContext);
      const selected = store.detail;
      remote.revision = 5;
      remote.products = [product("A", "Güncel ad", 7)];
      remote.publish = publish;

      await store.sync();

      assert.equal(requests.filter((url) => url.pathname === "/functions/v1/team-catalog-refresh").length, 1);
      assert.equal(store.productCatalogRevision, 5);
      assert.equal(store.detail, selected);
      assert.equal(selected.name, "Güncel ad");
      assert.equal(selected.draft_title, "Kaydedilmemiş meta");
      assert.deepEqual(store.toasts.map(({ kind, text }) => [kind, text]), [
        ["info", "IdeaSoft yenilemesi doğrulanamadı. Supabase’deki ortak katalog yüklendi."],
      ]);
    });
  }
});

test("manual sync reports failure when neither the publication nor the shared revision can be read", async (t) => {
  const { store, remote, requests } = fixture(t);
  remote.publish = () => { throw new TypeError("Failed to fetch"); };
  remote.beforeRevision = () => { throw new TypeError("Failed to fetch"); };

  await store.sync();

  assert.deepEqual(requests.map((url) => url.pathname), ["/functions/v1/team-catalog-refresh", "/rest/v1/team_catalog_state"]);
  assert.equal(store.productCatalogRevision, 4);
  assert.deepEqual(store.toasts.map(({ kind, text }) => [kind, text]), [
    ["error", "Error: IdeaSoft yenilemesi doğrulanamadı. Supabase’deki ortak katalog okunamadı."],
  ]);
  assert.equal(store.catalogSyncPhase, null);
  assert.equal(store.syncing, false);
});

test("manual sync uses the saved catalogue offline and does not publish", async (t) => {
  const { store, requests } = fixture(t);
  navigator.onLine = false;

  await store.sync();

  assert.deepEqual(requests, []);
  assert.equal(store.productCatalogRevision, 4);
  assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A"]);
  assert.deepEqual(store.toasts.map(({ kind, text }) => [kind, text]), [["info", "Bağlantı yok. Son indirilen katalog kullanılıyor."]]);
  assert.equal(store.catalogSyncPhase, null);
  assert.equal(store.syncing, false);
});

test("manual sync does not report success when the published revision has not loaded", async (t) => {
  const { store, remote, requests } = fixture(t);
  remote.publish = () => Response.json({ revision: 5, products: 2 });

  await store.sync();

  assert.equal(requests[0].pathname, "/functions/v1/team-catalog-refresh");
  assert.ok(requests.some((url) => url.pathname === "/rest/v1/team_catalog_state"));
  assert.ok(requests.every((url) => url.pathname !== "/rest/v1/team_catalog"));
  assert.equal(store.productCatalogRevision, 4);
  assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A"]);
  assert.equal(store.toasts.length, 1);
  assert.equal(store.toasts[0].kind, "error");
  assert.match(store.toasts[0].text, /Yeni sürüm bu cihaza henüz yüklenemedi/);
  assert.equal(store.catalogSyncPhase, null);
  assert.equal(store.syncing, false);
});

test("manual sync reports the IdeaSoft failure and leaves the existing catalogue displayed", async (t) => {
  const { store, remote, requests } = fixture(t);
  remote.publish = () => Response.json({ error: "catalog_feed_unavailable" }, { status: 502 });

  await store.sync();

  assert.deepEqual(requests.map((url) => url.pathname), ["/functions/v1/team-catalog-refresh"]);
  assert.equal(store.productCatalogRevision, 4);
  assert.deepEqual(store.allRows.map(({ sku }) => sku), ["A"]);
  assert.equal(store.toasts.length, 1);
  assert.equal(store.toasts[0].kind, "error");
  assert.match(store.toasts[0].text, /IdeaSoft XML’ine ulaşılamadı/);
  assert.equal(store.catalogSyncPhase, null);
  assert.equal(store.syncing, false);
});

test("an offline or obsolete scope probe leaves the displayed catalogue untouched", { timeout: 5_000 }, async (t) => {
  const { store, remote, requests, commands } = fixture(t);
  connection.teamReachable.value = false;
  await store.refreshOpenCatalog();
  assert.deepEqual(requests, []);
  connection.teamReachable.value = true;
  remote.revision = 5;
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  remote.beforeRevision = () => {
    started.resolve();
    return finish.promise;
  };
  const check = store.refreshOpenCatalog();
  await started.promise;
  connection.teamWorkspace.value = "33333333-3333-4333-8333-333333333333";
  finish.resolve();
  await check;
  assert.equal(store.productCatalogRevision, 4);
  assert.deepEqual(requests.map((url) => url.pathname), ["/rest/v1/team_catalog_state"]);
  assert.deepEqual(commands, []);
});
