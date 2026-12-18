export interface SalesProfile {
  first_name?: string;
  last_name?: string;
  address?: string;
  country_code?: string;
  postal_code?: string;
  customer_types?: CustomerType[];
  /** Müşterinin genelde tercih ettiği ödeme yöntemi; teklifte ödeme türünün varsayılanı olacak. */
  payment_preference?: PaymentPreference;
}

export type PaymentPreference = "transfer" | "card" | "term_7d";
export const paymentPreferences: Readonly<Record<PaymentPreference, string>> = {
  transfer: "Havale", card: "Kredi kartı", term_7d: "1 haftalık vadeli",
};
/** Teklif belgesinde ödeme şeklinin müşteriye görünen adı. */
export const paymentDocumentLabels: Readonly<Record<PaymentPreference, string>> = {
  transfer: "Havale / EFT", card: "Kredi kartı", term_7d: "1 hafta vadeli",
};

export type CustomerType = "dealer" | "corporate" | "individual";
export const customerTypes: Readonly<Record<CustomerType, string>> = {
  dealer: "Bayi", corporate: "Kurumsal", individual: "Bireysel",
};

export interface SalesContext {
  source?: string;
  segment?: string;
  /** Teklifin hangi ödeme şekli için verildiği; belgede görünür. */
  payment?: PaymentPreference;
}

/** Original source values stay separate from editable fields and financial calculations. */
export interface LegacyCustomer {
  id: string;
  source_fields?: Record<string, string | number | null>;
  created_at: string | null;
  is_active: boolean | null;
}

export interface LegacyQuoteLine {
  id: string;
  sku: string | null;
  product: string;
  amount: string | null;
  price: string;
  profitability: string;
  rank: number | null;
  is_active: boolean | null;
  created_at: string | null;
}

export interface LegacyQuote {
  id: string;
  original_no: string;
  company_id: string | null;
  source_id: number | null;
  segment_id: number | null;
  status_id: string | null;
  created_at: string | null;
  rank: number | null;
  is_active: boolean | null;
  items: LegacyQuoteLine[];
}

export function kobidestekStatus(code: string): "sent" | "won" | null {
  return code === "19" ? "sent" : code === "20" ? "won" : null;
}

/** Accept unambiguous decimal values. Missing or ambiguous values require review. */
export function kobidestekDecimal(raw: string | null): number | null {
  const value = raw?.trim() ?? "";
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(value)) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}
