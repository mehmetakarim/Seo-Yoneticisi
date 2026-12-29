import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createPinia } from "pinia";
import { createServer } from "vite";

let vite, useStore, connection, productSeo;
const workspace = "10000000-0000-4000-8000-000000000001";

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ useStore } = await vite.ssrLoadModule("/src/store.ts"));
  connection = await vite.ssrLoadModule("/src/teamConnection.ts");
  productSeo = await vite.ssrLoadModule("/src/teamProductSeo.ts");
});

after(async () => { await vite?.close(); });

test("the default all filter shows a catalogue whose products are already completed", () => {
  const store = useStore(createPinia());
  store.allRows = [
    { sku: "A", name: "Birinci ürün", overall: "tamamlandi", feed_changed: null },
    { sku: "B", name: "İkinci ürün", overall: "tamamlandi", feed_changed: "stok" },
  ];

  assert.equal(store.filter, "tumu");
  assert.deepEqual(store.visibleSkus, ["A", "B"]);
  assert.equal(store.filterCounts.tumu, 2);
  assert.equal(store.filterCounts.tamamlandi, 2);
  assert.equal(store.filterCounts.degisti, 1);

  store.setFilter("degisti");
  assert.deepEqual(store.visibleSkus, ["B"]);
  store.setFilter("tumu");
  assert.deepEqual(store.visibleSkus, ["A", "B"]);
});

test("product search recalculates filter counts without changing catalogue totals", () => {
  const store = useStore(createPinia());
  store.allRows = [
    { sku: "D1", name: "Delta yazıcı", overall: "eksik", feed_changed: null },
    { sku: "D2", name: "Delta aksesuar", overall: "tamamlandi", feed_changed: null },
    { sku: "B1", name: "Başka ürün", overall: "tamamlandi", feed_changed: null },
  ];

  store.setSearch(" DELTA ");
  assert.deepEqual(store.visibleSkus, ["D1", "D2"]);
  assert.equal(store.filterCounts.tumu, 2);
  assert.equal(store.filterCounts.tamamlandi, 1);
  assert.equal(store.counts.tumu, 3);
  assert.equal(store.counts.tamamlandi, 2);

  store.setFilter("tamamlandi");
  assert.deepEqual(store.visibleSkus, ["D2"]);
  store.setSearch("b1");
  assert.deepEqual(store.visibleSkus, ["B1"]);
});

function chatNavigationFixture(t) {
  connection.teamProject.value = "https://catalog.example.test";
  connection.teamWorkspace.value = workspace;
  connection.teamSession.value = { user: { id: "20000000-0000-4000-8000-000000000001" } };
  connection.teamAccessIssue.value = false;
  t.after(() => {
    connection.teamProject.value = "";
    connection.teamWorkspace.value = "";
    connection.teamSession.value = null;
    connection.teamAccessIssue.value = false;
  });

  const store = useStore(createPinia());
  const scope = productSeo.teamProductSeoScope();
  const report = [];
  store.toast = (...args) => { report.push(args); };
  store.allRows = [
    { sku: "D1", name: "Delta yazıcı", overall: "eksik" },
    { sku: "D2", name: "Delta aksesuar", overall: "tamamlandi" },
  ];
  const item = (sku) => ({ ...store.allRows.find((row) => row.sku === sku), team_seo_scope: scope });
  return { store, item, report };
}

test("opening a shared SKU reveals it in the catalogue and preserves a filter that already includes it", async (t) => {
  const { store, item, report } = chatNavigationFixture(t);
  const reads = [];
  store.readSelectedProduct = async (sku) => {
    reads.push(sku);
    return item(sku);
  };
  store.setSearch("yazıcı");
  store.setFilter("eksik");

  await store.openChatProduct("D2", workspace);

  assert.equal(store.page, "products");
  assert.equal(store.selectedSku, "D2");
  assert.equal(store.detail.name, "Delta aksesuar");
  assert.equal(store.search, "");
  assert.equal(store.filter, "tumu");
  assert.ok(store.visibleSkus.includes("D2"));

  store.setSearch("aksesuar");
  store.setFilter("tamamlandi");
  const activeDetail = store.detail;
  activeDetail.draft_title = "Kaydedilmemiş başlık";
  await store.openChatProduct("D2", workspace);
  assert.equal(store.search, "aksesuar");
  assert.equal(store.filter, "tamamlandi");
  assert.equal(store.detail, activeDetail);
  assert.equal(store.detail.draft_title, "Kaydedilmemiş başlık");
  assert.deepEqual(reads, ["D2"]);
  assert.deepEqual(report, []);
});

test("a missing shared SKU leaves the current screen and filters available", async (t) => {
  const { store, item, report } = chatNavigationFixture(t);
  store.selectedSku = "D1";
  store.detail = item("D1");
  store.setSearch("yazıcı");
  store.setFilter("eksik");
  store.readSelectedProduct = async () => { throw new Error("Ürün ortak katalogda bulunamadı."); };

  await store.openChatProduct("retired", workspace);

  assert.equal(store.page, "dashboard");
  assert.equal(store.detail.sku, "D1");
  assert.equal(store.search, "yazıcı");
  assert.equal(store.filter, "eksik");
  assert.deepEqual(report, [["Ürün ortak katalogda bulunamadı.", "error"]]);
});

test("a shared SKU cannot open from a different workspace or after the active workspace changes", async (t) => {
  const { store, item, report } = chatNavigationFixture(t);
  let readCount = 0;
  let resolveRead;
  store.readSelectedProduct = (sku) => {
    readCount++;
    return new Promise((resolve) => { resolveRead = () => resolve(item(sku)); });
  };
  await store.openChatProduct("D2", "outside-workspace");
  assert.equal(readCount, 0);

  const opening = store.openChatProduct("D2", workspace);
  connection.teamWorkspace.value = "next-workspace";
  resolveRead();
  await opening;

  assert.equal(store.page, "dashboard");
  assert.equal(store.detail, null);
  assert.deepEqual(report, []);
});
