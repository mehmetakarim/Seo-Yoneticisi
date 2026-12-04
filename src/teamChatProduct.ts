export type ChatProduct = { sku: string; name: string };

const productHeading = "Inside Manager · Ürün kartı";
const skuLabel = "SKU: ";
const messageLimit = 2_000;
const unsafeLineCharacters = /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

function validSku(sku: string) {
  return sku.length > 0 && sku === sku.trim() && !unsafeLineCharacters.test(sku);
}

// Keep the name and SKU readable in older clients that display the message as text.
export function chatProductBody({ sku, name }: ChatProduct): string | null {
  if (!validSku(sku)) return null;
  const skuLine = skuLabel + sku;
  const available = messageLimit - [...productHeading, ...skuLine].length - 2;
  if (available < 1) return null;
  const title = name.replace(new RegExp(unsafeLineCharacters, "gu"), " ").trim() || sku;
  const shortTitle = [...title].slice(0, available).join("").trimEnd();
  return [productHeading, shortTitle, skuLine].join("\n");
}

export function parseChatProduct(body: string): ChatProduct | null {
  if (!body.startsWith(productHeading + "\n") || [...body].length > messageLimit) return null;
  const lines = body.split("\n");
  const [, name, skuLine] = lines;
  if (lines.length !== 3 || !name || name !== name.trim() || unsafeLineCharacters.test(name)
    || !skuLine.startsWith(skuLabel)) return null;
  const sku = skuLine.slice(skuLabel.length);
  return validSku(sku) ? { sku, name } : null;
}
