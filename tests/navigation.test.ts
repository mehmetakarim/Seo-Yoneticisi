import test from "node:test";
import assert from "node:assert/strict";
import { groupedNav, rootOf, tabsOf } from "../src/navigation.ts";

test("SEO raporları menüde tek öğe, ekranda sekme", () => {
  const items = groupedNav().flatMap((group) => group.items.map((item) => item.key));
  assert.ok(items.includes("overview"));
  for (const page of ["opportunities", "striking", "decay", "cannibal", "eol", "contentgap"] as const) {
    assert.ok(!items.includes(page), `${page} menüde ayrı öğe olmamalı`);
    assert.equal(rootOf(page), "overview");
  }
  assert.deepEqual(tabsOf("decay").map((tab) => tab.key), ["overview", "opportunities", "striking", "decay", "cannibal", "eol", "contentgap"]);
  assert.equal(tabsOf("overview")[0].label, "Özet");
});

test("sekmesi olmayan sayfa kendi köküdür", () => {
  assert.equal(rootOf("profit"), "profit");
  assert.deepEqual(tabsOf("profit"), []);
});
