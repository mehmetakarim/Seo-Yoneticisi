import { kobidestekStatus, type CustomerType, type LegacyCustomer } from "./kobidestekSales.ts";

export interface SourceCustomer {
  id: string; authorized: string; company: string; firstname?: string; lastname?: string;
  phone?: string; email?: string; address?: string; country_code?: string; postal_code?: string;
  types?: CustomerType[]; created_at: string | null; is_active: boolean | null;
  source_fields?: LegacyCustomer["source_fields"];
}
export interface SourceOffer {
  id: string; no: string; customer_id: string | null; status_id: string;
  source_id: number | null; segment_id: number | null; note?: string;
  created_at: string | null; is_active: boolean | null; rank?: number;
}
export interface SourceLine {
  id: string; offer_no: string; product: string; sku?: string | null;
  amount: string | null; price: string; profitability: string; created_at: string | null;
  is_active: boolean | null; rank?: number;
}
export interface SourceSales {
  customers: SourceCustomer[];
  offers: SourceOffer[];
  lines: SourceLine[];
  resources: Record<string, string>;
}

/** Explicit accounting basis supplied at rehearsal. No cost or event date is inferred. */
export interface SalesBasis { currency: "USD" | "TRY"; taxRate: number; }
export interface Period { from: string; through: string; legacyMonthEnd?: boolean; }

const scale = 10n ** 6n;
export function normalizeSalesDecimal(value: string | null): string {
  const trimmed = value?.trim() ?? "";
  return /^[+-]?\d{1,14},\d{1,2}$/.test(trimmed) ? trimmed.replace(",", ".") : trimmed;
}

function decimal(value: string | null): bigint | null {
  const match = /^([+-]?)(\d{1,14})(?:\.(\d{1,6}))?$/.exec(normalizeSalesDecimal(value));
  if (!match) return null;
  const [, sign, whole, digits = ""] = match;
  const units = BigInt(whole) * scale + BigInt(digits.padEnd(6, "0"));
  return sign === "-" ? -units : units;
}

function amount(value: bigint, places = 12): string {
  const digits = (value < 0n ? -value : value).toString().padStart(places + 1, "0");
  return (value < 0n ? "-" : "") + digits.slice(0, -places) + "." + digits.slice(-places);
}

function timestamp(value: string | null): string | null {
  if (!value || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(value)) return null;
  const iso = value.replace(" ", "T");
  const date = new Date(iso + "Z");
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== iso ? null : iso;
}

const within = (day: string, period: Period) => day >= period.from && day <= period.through;

function indexRows<T extends { id: string }>(rows: T[]): Map<string, T> {
  const indexed = new Map<string, T>();
  for (const row of rows) {
    if (!/^[1-9][0-9]*$/.test(row.id) || indexed.has(row.id)) throw new Error("Kaynak kimliği eksik veya yineleniyor.");
    indexed.set(row.id, row);
  }
  return indexed;
}

export function mergeSalesSnapshot(base: SourceSales, delta: SourceSales): SourceSales {
  const merge = <T extends { id: string }>(before: T[], next: T[]) =>
    [...new Map([...indexRows(before), ...indexRows(next)]).values()].sort((a, b) => a.id.localeCompare(b.id));
  return {
    customers: merge(base.customers, delta.customers),
    offers: merge(base.offers, delta.offers),
    lines: merge(base.lines, delta.lines),
    resources: { ...base.resources, ...delta.resources },
  };
}

export function compareSales(source: SourceSales, period: Period, basis: SalesBasis, occupiedNumbers: readonly string[] = []) {
  if (!["TRY", "USD"].includes(basis.currency) || !Number.isFinite(basis.taxRate) || basis.taxRate < 0 || basis.taxRate > 100) {
    throw new Error("Para birimini ve doğrulanmış KDV oranını seçin.");
  }
  if (!timestamp(period.from + "T00:00:00") || !timestamp(period.through + "T00:00:00") || period.from > period.through) {
    throw new Error("Geçerli bir tarih aralığı seçin.");
  }
  const customers = indexRows(source.customers);
  indexRows(source.offers);
  indexRows(source.lines);
  const offers = new Map<string, SourceOffer>();
  for (const offer of source.offers) {
    if (!offer.no.trim() || offers.has(offer.no)) throw new Error("Kaynak teklif numarası boş veya yineleniyor.");
    offers.set(offer.no, offer);
  }
  const lineEntries = new Map<string, SourceLine[]>();
  let sourceVolume = 0n, matchedVolume = 0n, sourceProfit = 0n, matchedProfit = 0n;
  let sourceNet = 0n, matchedNet = 0n;
  const missingCustomers: string[] = [], orphanLines: string[] = [], noSegment: string[] = [];
  const invalidLines: string[] = [], invalidOffers: string[] = [], numberCollisions: string[] = [];
  const invalidCustomers: string[] = [];
  for (const person of source.customers) if (!person.authorized.trim() || !timestamp(person.created_at)) invalidCustomers.push(person.id);
  for (const offer of source.offers) {
    if (!offer.customer_id || !customers.has(offer.customer_id)) missingCustomers.push(offer.id);
    if (!offer.segment_id || !source.resources[String(offer.segment_id)]) noSegment.push(offer.id);
    if (!kobidestekStatus(offer.status_id) || !timestamp(offer.created_at)) invalidOffers.push(offer.id);
    if (occupiedNumbers.includes(offer.no)) numberCollisions.push(offer.no);
  }
  for (const line of source.lines) {
    const offer = offers.get(line.offer_no);
    if (!offer) orphanLines.push(line.id);
    const qty = decimal(line.amount), price = decimal(line.price), profit = decimal(line.profitability);
    const date = timestamp(line.created_at);
    if (qty === null || qty <= 0n || price === null || price < 0n || profit === null || !date || !line.product.trim()) {
      invalidLines.push(line.id);
    }
    // Each source total uses its original date basis and includes inactive rows.
    // Quarantined values that cannot be parsed are separately counted.
    const countable = offer && !invalidOffers.includes(offer.id) && !invalidLines.includes(line.id);
    if (offer) {
      const group = lineEntries.get(offer.no) ?? [];
      group.push(line);
      lineEntries.set(offer.no, group);
    }
    if (date && within(date.slice(0, 10), period)
      && (!period.legacyMonthEnd || date <= period.through + "T00:00:00") && qty !== null) {
      if (price !== null) {
        sourceVolume += qty * price;
        if (countable) matchedVolume += qty * price;
      }
      if (profit !== null) {
        sourceProfit += qty * profit;
        if (countable) matchedProfit += qty * profit;
      }
    }
    const offerDate = timestamp(offer?.created_at ?? null)?.slice(0, 10);
    if (offer?.status_id === "20" && offerDate && within(offerDate, period) && qty !== null && profit !== null) {
      sourceNet += qty * profit;
      if (countable) matchedNet += qty * profit;
    }
  }
  const projections = {
    customers: source.customers.filter(p => !invalidCustomers.includes(p.id)).map(p => ({
      id: p.id, name: p.authorized, company: p.company, phone: p.phone ?? "", email: p.email ?? "",
      created_at: timestamp(p.created_at), archived: p.is_active === false,
      sales_profile: { first_name: p.firstname, last_name: p.lastname, address: p.address,
        country_code: p.country_code, postal_code: p.postal_code, customer_types: p.types },
      legacy: { id: p.id, created_at: p.created_at, is_active: p.is_active, source_fields: p.source_fields },
    })),
    offers: source.offers.filter(o => !invalidOffers.includes(o.id)).map(o => {
      const sourceLines = lineEntries.get(o.no) ?? [];
      return {
        id: o.id, no: o.no, customer_id: o.customer_id && customers.has(o.customer_id)
          && !invalidCustomers.includes(o.customer_id) ? o.customer_id : null,
        status: kobidestekStatus(o.status_id), currency: basis.currency, created_at: timestamp(o.created_at), note: o.note ?? "",
        sales_context: { source: source.resources[String(o.source_id)] ?? "", segment: source.resources[String(o.segment_id)] ?? "" },
        legacy: { id: o.id, original_no: o.no, company_id: o.customer_id, source_id: o.source_id,
          segment_id: o.segment_id, status_id: o.status_id, created_at: o.created_at, rank: o.rank, is_active: o.is_active, items: sourceLines },
        items: sourceLines.filter(line => !invalidLines.includes(line.id))
          .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.id.localeCompare(b.id))
          .map(line => ({ id: line.id, sku: line.sku ?? null, name: line.product, qty: amount(decimal(line.amount)!, 6),
            unit_price: amount(decimal(line.price)!, 6), tax_rate: basis.taxRate, cost: null })),
      };
    }),
  };
  const totals = [
    { label: "Teklif tutarı", source: sourceVolume, projected: matchedVolume },
    { label: "Kalem kârlılığı", source: sourceProfit, projected: matchedProfit },
    { label: "Sipariş net kârlılığı", source: sourceNet, projected: matchedNet },
  ].map(m => ({ label: m.label, source: amount(m.source), target: amount(m.projected), difference: amount(m.source - m.projected) }));
  const daily = source.offers.filter(o => o.is_active === true && timestamp(o.created_at)?.slice(0, 10) === period.through)
    .map(o => ({ no: o.no, status: kobidestekStatus(o.status_id), lineCount: (lineEntries.get(o.no) ?? []).filter(l => l.is_active === true).length }));
  return { projections, totals, daily, issues: { missingCustomers, orphanLines, noSegment, invalidLines, invalidOffers, invalidCustomers, numberCollisions },
    counts: { customers: source.customers.length, offers: source.offers.length, lines: source.lines.length,
      readyCustomers: projections.customers.length, readyOffers: projections.offers.length,
      readyLines: projections.offers.reduce((n, o) => n + o.items.length, 0) } };
}
