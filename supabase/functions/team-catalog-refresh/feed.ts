import { SaxesParser } from "saxes";

export type CatalogProduct = { sku: string; name: string; facts: Record<string, string | number | null> };

const textFacts = {
  id: "id",
  status: "status",
  brand: "productBrand",
  main_category: "mainCategory",
  category: "category",
  quantity_status: "quantityStatus",
  url: "url",
  img_url: "imgUrl",
  picture2: "picture2Path",
  picture3: "picture3Path",
  picture4: "picture4Path",
  title: "title",
  descriptions: "descriptions",
  keywords: "keywords",
  search_keywords: "searchKeywords",
  details: "details",
  currency_abbr: "currencyAbbr",
};

const fields = new Set([
  "sku", "name", ...Object.values(textFacts), "quantity", "price1", "buyingPrice", "tax", "priceTaxWithCur",
]);
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function trim(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

function price(value: string | undefined): number | null {
  if (value === undefined) return null;
  const normalized = value.replaceAll(",", ".");
  if (!decimal.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function liraPrice(value: string | undefined): number | null {
  if (value === undefined) return null;
  // priceTaxWithCur also includes the currency label. The last separator is the decimal mark.
  const cleaned = value.replace(/[^\d.,]/g, "");
  const comma = cleaned.lastIndexOf(",");
  const dot = cleaned.lastIndexOf(".");
  if (comma === -1) return price(cleaned);
  return price(comma > dot ? cleaned.replaceAll(".", "") : cleaned.replaceAll(",", ""));
}

function quantity(value: string | undefined): number | null {
  if (value === undefined || !/^[+-]?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed || 0 : null;
}

function product(values: Map<string, string>, seen: Set<string>): CatalogProduct {
  const sku = values.get("sku");
  const name = values.get("name");
  if (!sku || !name) throw new Error("Catalog product requires a SKU and a name");
  if (seen.has(sku)) throw new Error("Duplicate catalog SKU");
  seen.add(sku);

  const facts: CatalogProduct["facts"] = {
    ...Object.fromEntries(Object.entries(textFacts).map(([key, field]) => [key, values.get(field) ?? null])),
    quantity: quantity(values.get("quantity")),
    price1: price(values.get("price1")),
    buying_price: price(values.get("buyingPrice")),
    tax_rate: price(values.get("tax")),
    price_tl: liraPrice(values.get("priceTaxWithCur")),
  };
  return { sku, name, facts };
}

export function parseCatalogFeed(xml: string, minimum: number): CatalogProduct[] {
  if (!Number.isSafeInteger(minimum) || minimum < 1) throw new Error("Invalid catalog minimum");

  const products: CatalogProduct[] = [];
  const seen = new Set<string>();
  const parser = new SaxesParser();
  let depth = 0;
  let current: Map<string, string> | undefined;
  let field: { name: string; content: string } | undefined;

  parser.on("error", () => { throw new Error("Invalid catalog XML"); });
  parser.on("doctype", () => { throw new Error("DOCTYPE is not allowed in catalog XML"); });
  parser.on("opentag", ({ name }) => {
    depth++;
    if (depth === 1 && name !== "products") throw new Error("Unexpected catalog XML root");
    if (depth === 2 && name === "product") current = new Map();
    if (depth === 3 && current && fields.has(name)) {
      if (current.has(name)) throw new Error("Duplicate catalog product field");
      field = { name, content: "" };
    } else if (field) {
      throw new Error("Catalog product fields must contain text");
    }
  });
  const readText = (value: string) => {
    if (field) field.content += value;
    else if ((depth === 1 || (depth === 2 && current)) && trim(value)) {
      throw new Error("Unexpected text in catalog XML");
    }
  };
  parser.on("text", readText);
  parser.on("cdata", readText);
  parser.on("closetag", () => {
    if (current && field && depth === 3) {
      current.set(field.name, trim(field.content));
      field = undefined;
    } else if (current && depth === 2) {
      products.push(product(current, seen));
      current = undefined;
    }
    depth--;
  });

  parser.write(xml).close();
  if (products.length < minimum) throw new Error("Catalog has fewer products than the configured minimum");
  return products;
}
