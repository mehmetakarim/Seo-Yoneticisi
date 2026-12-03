import { invoke } from "@tauri-apps/api/core";
import type { ProductDraftPart } from "./teamProductSeo";
import type { IdeasoftPreview, ProductDetail } from "./types";

export type ProductStoreProof = Partial<Record<ProductDraftPart, string>>;

export function productStoreProofScope(detail: ProductDetail, domain?: string) {
  return detail.team_seo_scope ?? JSON.stringify(["ideasoft-local", domain?.trim().toLowerCase() ?? ""]);
}

export function productStoreStamp(detail: ProductDetail, part: ProductDraftPart | "keyword") {
  const keyword = detail.target_keyword?.trim() ?? "";
  switch (part) {
    case "keyword": return keyword;
    case "meta": return JSON.stringify([
      (detail.draft_title ?? detail.title ?? "").trim(),
      (detail.draft_descriptions ?? detail.descriptions ?? "").trim(),
      (detail.draft_keywords ?? detail.keywords ?? detail.draft_search_keywords ?? "").trim(),
      (detail.draft_search_keywords ?? detail.search_keywords ?? "").trim(),
      keyword,
    ]);
    case "details": return detail.draft_details ?? detail.details ?? "";
    case "tech": return JSON.stringify((detail.tech_specs ?? []).map(
      ({ group, rows }) => [group, rows.map(({ label, value }) => [label, value])],
    ));
  }
}

export const storeSeoParts: ProductDraftPart[] = ["meta", "details", "tech"];

export function confirmedStoreParts(parts: string[], preview: IdeasoftPreview) {
  const { local } = preview;
  const detail = local.detail as { details?: string; extraDetails?: string } | undefined;
  return storeSeoParts.filter((part) => parts.includes(part) && (
    (part === "meta" && [local.pageTitle, local.metaDescription, local.metaKeywords, local.searchKeywords]
      .some((value) => typeof value === "string" && value.length > 0)) ||
    (part === "details" && Boolean(detail?.details)) ||
    (part === "tech" && Boolean(detail?.extraDetails))
  ));
}

const proofKey = (sku: string, part: ProductDraftPart) => `ideasoft-verified:${part}:${sku}`;

export async function readStoreProof(scope: string, sku: string): Promise<ProductStoreProof> {
  const entries = await Promise.all(storeSeoParts.map(async (part) =>
    [part, await invoke<string | null>("team_cache", { scope, request: { action: "read", key: proofKey(sku, part) } })] as const));
  return Object.fromEntries(entries.filter(([, stamp]) => typeof stamp === "string"));
}

export function writeStoreProof(scope: string, sku: string, part: ProductDraftPart, stamp: string) {
  return invoke("team_cache", { scope, request: { action: "write", key: proofKey(sku, part), data: stamp } });
}
