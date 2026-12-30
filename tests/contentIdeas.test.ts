import assert from "node:assert/strict";
import test from "node:test";
import { contentIdeas, IDEA_LIMIT, type IdeaGap } from "../src/contentIdeas.ts";

const gap = (query: string, impressions: number, page_kind = "product"): IdeaGap =>
  ({ query, impressions, position: 5.9, page_kind, page: page_kind === "home" ? "https://www.ornekmagaza.com" : "https://www.ornekmagaza.com/urun/x" });
const products = [
  { sku: "CR-K2", name: "Creality K2 Plus 3D Yazıcı", brand: "Creality", category: "3D Yazıcı" },
  { sku: "CR-K1", name: "Creality K1C 3D Yazıcı", brand: "Creality", category: "3D Yazıcı" },
  { sku: "CR-F2", name: "Creality Falcon2 Lazer Gravür Makinesi", brand: "Creality", category: "Lazer" },
  { sku: "CR-F1", name: "Creality Falcon T1 Lazer Gravür Makinesi", brand: "Creality", category: "Lazer" },
  { sku: "FW-1", name: "Fortinet 40F Firewall Cihazı", brand: "Fortinet", category: "Güvenlik Duvarı" },
  { sku: "FW-2", name: "Fortinet 60F Firewall Cihazı", brand: "Fortinet", category: "Güvenlik Duvarı" },
];
const money = [
  { sku: "cr-k2", qty: 2, revenue: 90_000, profit: 400 },
  { sku: "CR-K1", qty: 1, revenue: 30_000, profit: null },
  { sku: "FW-1", qty: 1, revenue: 20_000, profit: 50 },
];
const run = (gaps: IdeaGap[], extra: Partial<Parameters<typeof contentIdeas>[0]> = {}) =>
  contentIdeas({ gaps, navigational: [], products, money, pages: [], days: 90, ...extra });

test("an idea is ranked by the profit of the products the search relates to", () => {
  const ideas = run([gap("lazer gravür", 900), gap("creality yazıcı", 191), gap("firewall cihazı", 53)]);
  assert.deepEqual(ideas.map((idea) => [idea.query, idea.kind, idea.title]), [
    ["creality yazıcı", "category", "Creality Yazıcı"],
    ["firewall cihazı", "category", "Firewall Cihazı"],
    ["lazer gravür", "category", "Lazer Gravür"],
  ]);
  const [first] = ideas;
  // Alış fiyatı bilinmeyen satış gelire girer, kâra girmez; stok kodu büyük-küçük harfe bakmaz.
  assert.deepEqual([first.products, first.sellers, first.profit, first.revenue, first.ranking, first.days], [2, 2, 400, 120_000, "product", 90]);
});

test("searches that need no new page produce no idea", () => {
  const ideas = run([
    gap("dell latitude 5430", 232), gap("21sr006rtx", 400), // model ve stok kodu
    gap("ornekmagaza", 245, "home"), gap("ornek magaza destek", 112, "home"), gap("ornek", 68, "home"), // kendi adımız
    gap("itopya", 2588, "home"), // katalogda karşılığı yok
    gap("fortinet 40f", 300), // tek ürün: kategori olmaz
    gap("lazer gravür", 30), // gürültü eşiğinin altı
  ]);
  assert.deepEqual(ideas, []);
});

test("an existing page changes or cancels the suggestion", () => {
  const pages = [{ kind: "category", name: "Lazer Gravür Makineleri" }, { kind: "blog", name: "Firewall Cihazı Nedir?" }];
  const ideas = run([gap("lazer gravür", 358), gap("firewall cihazı nedir", 80), gap("3d yazıcı nasıl seçilir", 70)], { pages });
  // Kategori varsa rehber yazısı önerilir; aynı konuda yazı varsa öneri çıkmaz; soru soran arama yazı ister.
  assert.deepEqual(ideas.map((idea) => [idea.kind, idea.title]), [
    ["blog", "3d Yazıcı Nasıl Seçilir"],
    ["blog", "Lazer Gravür Rehberi: Nasıl Seçilir?"],
  ]);
});

test("a brand search suggests a brand page only when none exists", () => {
  const navigational = [{ query: "creality", impressions: 500, position: 8 }, { query: "fortinet", impressions: 90, position: 12 }, { query: "teamviewer", impressions: 444, position: 9 }];
  const ideas = run([], { navigational, pages: [{ kind: "brand", name: "Fortinet" }] });
  assert.deepEqual(ideas.map((idea) => [idea.kind, idea.title, idea.products, idea.profit]), [["brand", "Creality", 4, 400]]);
});

test("the same or a narrower suggestion is listed once, and the list is capped", () => {
  const ideas = run([gap("creality yazıcı", 100), gap("creality yazıcı", 191), gap("creality 3d yazıcı", 60)]);
  assert.deepEqual(ideas.map((idea) => [idea.title, idea.impressions]), [["Creality Yazıcı", 191]]);

  const word = (i: number) => String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)) + "kalem";
  const many = Array.from({ length: 30 }, (_, i) => [
    { sku: `S${i}a`, name: `${word(i)} ürün alfa`, brand: "", category: "" },
    { sku: `S${i}b`, name: `${word(i)} ürün beta`, brand: "", category: "" },
  ]).flat();
  const capped = contentIdeas({
    gaps: Array.from({ length: 30 }, (_, i) => gap(`${word(i)} ürün`, 100 + i)), navigational: [], products: many, money: [], pages: [], days: 90,
  });
  assert.equal(capped.length, IDEA_LIMIT);
  assert.equal(capped[0].impressions, 129);
});
