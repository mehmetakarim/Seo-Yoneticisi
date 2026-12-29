/** Siparişler ekranının liste ve detayının ortak kullandığı satır tipi ve biçimleyiciler. */
import type { SalesAbandoned, SalesOrder, SalesState } from "../../teamSales";

export type SalesView = "orders" | "abandoned_orders" | "abandoned_carts";
export type SalesRow =
  | { key: string; type: "order"; date: string | null; total: number | null; order: SalesOrder }
  | { key: string; type: "abandoned"; date: string | null; total: number | null; abandoned: SalesAbandoned };

export const STATE: Record<SalesState, { label: string; tone: string }> = {
  sale: { label: "Satış", tone: "tamamlandi" },
  pending: { label: "Onay bekliyor", tone: "bekliyor" },
  excluded: { label: "Sayılmıyor", tone: "eksik" },
};

const plain = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
export function money(value: number | null, currency: string) {
  if (value === null) return "—";
  try {
    return new Intl.NumberFormat("tr-TR", { style: "currency", currency: currency === "TL" || !currency ? "TRY" : currency }).format(value);
  } catch {
    return `${plain.format(value)} ${currency}`;
  }
}
export const quantity = (value: number | null) => value === null ? "" : plain.format(value);

const dayFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const valid = (value: string | null) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
};
export const day = (value: string | null) => { const date = valid(value); return date ? dayFormat.format(date) : ""; };
export const dateTime = (value: string | null) => { const date = valid(value); return date ? timeFormat.format(date) : "—"; };

export const orderTitle = (order: SalesOrder) => order.billing_name || order.customer_name || "Adsız müşteri";
export const abandonedTitle = (row: SalesAbandoned) => row.customer_name || row.customer_email || "Üye girişi yapmamış ziyaretçi";
