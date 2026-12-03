import { invoke } from "@tauri-apps/api/core";
import { getAvailableTeamFunctionSession } from "./teamConnection";
import type { ProductDetail } from "./types";

export function generateTeamProductDetails(product: ProductDetail, draft: Record<string, unknown>) {
  return invoke<Record<string, unknown>>("generate_shared_details", {
    product: { name: product.name, brand: product.brand, category: product.category, main_category: product.main_category },
    content: { html: product.details, gallery: product.gallery },
    draft,
    session: getAvailableTeamFunctionSession(),
  });
}

export function restoreTeamProductDetails(draft: Record<string, unknown>, index: number) {
  return invoke<Record<string, unknown>>("restore_shared_details_version", { draft, index });
}
