import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createPinia } from "pinia";
import { createServer } from "vite";

let vite, useStore;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  ({ useStore } = await vite.ssrLoadModule("/src/store.ts"));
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
