/**
 * Teklif sahibi (Kanzo #559): süzgeç ve kişi bazında açık teklif özeti.
 *
 * Saf modül; Supabase'e dokunan kısım `teamQuotes.ts`te.
 */
export type QuoteOwner = { id: string; name: string };

type OwnedQuote = { owner_id?: string | null; status: string; currency: string; grand_total: number };

/**
 * Süzgeç değerleri: "all" herkes, "me" bende, "none" sahipsiz, aksi halde üye kimliği.
 * Boş metin kullanılmıyor: `bl-select` boş değeri "seçim yok" sayıp alanı boş çiziyor.
 */
export const OWNER_ALL = "all";
export const OWNER_ME = "me";
export const OWNER_NONE = "none";

export function matchesOwner(quote: Pick<OwnedQuote, "owner_id">, filter: string, me: string | null): boolean {
  const owner = quote.owner_id ?? null;
  if (filter === OWNER_ALL) return true;
  if (filter === OWNER_NONE) return owner === null;
  if (filter === OWNER_ME) return !!me && owner === me;
  return owner === filter;
}

/** Çalışma alanından ayrılmış üyenin teklifi adsız kalmasın. */
export function ownerName(id: string | null | undefined, owners: readonly QuoteOwner[]): string {
  if (!id) return "Sahipsiz";
  return owners.find((owner) => owner.id === id)?.name ?? "Eski üye";
}

export type OwnerOpen = { id: string | null; name: string; count: number; totals: [string, number][] };

/**
 * Kimin elinde kaç açık (gönderilmiş, kapanmamış) teklif var. Açık teklifi olmayan kişi
 * listelenmez; sahipsizler sona düşer.
 */
export function openByOwner(quotes: readonly OwnedQuote[], owners: readonly QuoteOwner[]): OwnerOpen[] {
  const rows = new Map<string | null, OwnerOpen>();
  for (const quote of quotes) {
    if (quote.status !== "sent") continue;
    const id = quote.owner_id ?? null;
    let row = rows.get(id);
    if (!row) rows.set(id, row = { id, name: ownerName(id, owners), count: 0, totals: [] });
    row.count++;
    const total = row.totals.find(([currency]) => currency === quote.currency);
    if (total) total[1] += quote.grand_total;
    else row.totals.push([quote.currency, quote.grand_total]);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, totals: row.totals.sort(([a], [b]) => a.localeCompare(b)) }))
    .sort((a, b) => Number(a.id === null) - Number(b.id === null) || b.count - a.count || a.name.localeCompare(b.name, "tr"));
}
