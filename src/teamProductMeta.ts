import { invoke } from "@tauri-apps/api/core";
import { getAvailableTeamFunctionSession } from "./teamConnection";
import type { ProductDetail } from "./types";

export function generateTeamProductMeta(product: ProductDetail, draft: Record<string, unknown>) {
  return invoke<Record<string, unknown>>("generate_shared_product_meta", {
    product: { name: product.name, brand: product.brand, category: product.category, main_category: product.main_category },
    draft,
    session: getAvailableTeamFunctionSession(),
  });
}

export function restoreTeamProductMeta(draft: Record<string, unknown>, index: number) {
  return invoke<Record<string, unknown>>("restore_shared_product_meta", { draft, index });
}
