import assert from "node:assert/strict";
import test from "node:test";
import { parseCatalogFeed } from "./feed.ts";

const record = (sku: string, name = "Ürün", extra = "") =>
  `<product><sku>${sku}</sku><name>${name}</name>${extra}</product>`;
const feed = (...products: string[]) => `<products>${products.join("")}</products>`;

test("maps the IdeaSoft XML contract including CDATA, price formats and missing facts", () => {
  const input = `<?xml version="1.0" encoding="utf-8"?>
    <products>
      <product>
        <id> 34 </id><sku><![CDATA[ A.01 ]]></sku><name>Sony &amp; Klavye &#x130;</name><status>1</status>
        <productBrand><![CDATA[Sony]]></productBrand><mainCategory>Elektronik</mainCategory>
        <category>Aksesuar</category><quantity>+12</quantity><quantityStatus><![CDATA[ var ]]></quantityStatus>
        <url><![CDATA[ https://example.test/a?a=1&b=2 ]]></url><imgUrl>https://example.test/1.png</imgUrl>
        <picture2Path>https://example.test/2.png</picture2Path><picture3Path/><picture4Path></picture4Path>
        <title><![CDATA[  Ürün başlığı  ]]></title><keywords>klavye</keywords><searchKeywords><![CDATA[]]></searchKeywords>
        <details><![CDATA[<h2>Başlık &amp; bilgi</h2>]]>&lt;p&gt;Metin&lt;/p&gt;</details>
        <currencyAbbr>USD</currencyAbbr><price1>12,50</price1><buyingPrice>1.2e+1</buyingPrice>
        <tax>20</tax><priceTaxWithCur>42.774,88 TL</priceTaxWithCur>
        <feedMetadata><name>Farklı ad</name></feedMetadata>
      </product>
      <metadata><product><sku>IGNORED</sku><name>İçe alınmaz</name></product></metadata>
    </products>`;

  assert.deepEqual(parseCatalogFeed(input, 1), [{ sku: "A.01", name: "Sony & Klavye İ", facts: {
    id: "34", status: "1", brand: "Sony", main_category: "Elektronik", category: "Aksesuar",
    quantity: 12, quantity_status: "var", url: "https://example.test/a?a=1&b=2",
    img_url: "https://example.test/1.png", picture2: "https://example.test/2.png", picture3: "", picture4: "",
    title: "Ürün başlığı", descriptions: null, keywords: "klavye", search_keywords: "",
    details: "<h2>Başlık &amp; bilgi</h2><p>Metin</p>", currency_abbr: "USD",
    price1: 12.5, buying_price: 12, tax_rate: 20, price_tl: 42774.88,
  } }]);
});

test("preserves negative stock, rejects invalid numbers, and handles alternate lira separators", () => {
  const result = parseCatalogFeed(feed(
    record("A", "Ürün", "<quantity>-2</quantity><price1>-1</price1><buyingPrice>0x100</buyingPrice><tax>1e999</tax><priceTaxWithCur>₺42,774.88</priceTaxWithCur>"),
    record("B", "Ürün", "<quantity>2.5</quantity><price1>0</price1><buyingPrice/><tax>,2</tax><priceTaxWithCur>100,0TL</priceTaxWithCur>"),
    record("C", "Ürün", "<quantity>9007199254740993</quantity><price1>12,34,56</price1><priceTaxWithCur>TL</priceTaxWithCur>"),
  ), 3);
  assert.deepEqual(result.map(({ facts: f }) => [f.quantity, f.price1, f.buying_price, f.tax_rate, f.price_tl]), [
    [-2, null, null, null, 42774.88],
    [null, 0, null, 0.2, 100],
    [null, null, null, null, null],
  ]);
});

test("rejects malformed, truncated, ambiguous and incomplete snapshots before returning products", () => {
  const invalid = [
    "", "<html/>", `<unknown>${record("A")}</unknown>`,
    feed(), feed(record("  ")), feed(record("A", "")),
    feed(record("A"), record(" A ")), `${feed(record("A"))}<unexpected/>`,
    `<products>${record("A")}`, feed(record("A"), "<product><sku>B</sku></product>"),
    feed(record("A", "Ürün", "<sku>B</sku>")), feed(record("<part>A</part>")),
    feed(record("A", "&unknown;")), feed(record("A"), "Unexpected text"),
  ];
  for (const input of invalid) assert.throws(() => parseCatalogFeed(input, 1), input);
  assert.throws(() => parseCatalogFeed(feed(record("A")), 2), /fewer products/);
  assert.throws(() => parseCatalogFeed(feed(record("A")), 0), /minimum/);
});

test("rejects both internal and external DOCTYPE definitions", () => {
  for (const declaration of [
    '<!DOCTYPE products [<!ENTITY extra "replacement">]>',
    '<!DOCTYPE products SYSTEM "https://example.test/products.dtd">',
  ]) assert.throws(() => parseCatalogFeed(declaration + feed(record("A")), 1), /DOCTYPE/);
});
