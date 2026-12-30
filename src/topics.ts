/**
 * Görev konuları ve seans istatistikleri — Görevler listesi, odak ekranı ve seans özeti ortak kullanır.
 * Saf modül: ağ ya da uygulama durumu okumaz. Konu renkleri `styles.css` içindeki `.k-<konu>` kurallarında.
 */
import type { Bucket } from "./types";

export type Topic = "sales" | "customer" | "product" | "data" | "content" | "seo";
export interface TopicInfo { key: Topic; label: string; icon: string; hint: string; buckets: Bucket[] }

// Sıra işin doğasını izler: önce bekleyen insan (satış, müşteri), sonra ürün ve veri, sonra içerik ve SEO.
export const TOPICS: TopicInfo[] = [
  { key: "sales", label: "Terk edilen sepet", icon: "cart", hint: "Almaya niyetlenmiş müşteriler — arayın, satış soğumadan", buckets: ["abandoned"] },
  { key: "customer", label: "Müşteri", icon: "users", hint: "Dönüş bekleyen kişiler ve teklifler", buckets: ["contact"] },
  { key: "product", label: "Ürün", icon: "box", hint: "Satış verisine göre ilgilenilecek ürünler — satanın sayfasını tamamlayın, satmayanın nedenini bulun", buckets: ["sold_page", "no_sales"] },
  { key: "data", label: "Alış fiyatı", icon: "tag", hint: "Satılmış ama kârı ölçülemeyen ürünler — IdeaSoft ürün kartına alış fiyatını girin", buckets: ["cost"] },
  { key: "content", label: "İçerik fikri", icon: "fileEdit", hint: "Aranıyor ama karşılayan sayfamız yok — ilgili ürünleri kâr getiren aramalara kategori, marka sayfası ya da blog yazısı açın", buckets: ["content"] },
  { key: "seo", label: "SEO", icon: "search", hint: "Kaybedilen satışı durduran sayfa işleri — satın alınamayan sayfaya giden trafik ve canlıdaki yanlış içerik", buckets: ["urgent", "leverage", "leak", "upkeep", "review"] },
];

export const topicOfBucket = (bucket: string): TopicInfo =>
  TOPICS.find((topic) => (topic.buckets as string[]).includes(bucket)) ?? TOPICS[TOPICS.length - 1];

/**
 * Seans özetindeki iş türü sayılarını konuya toplar. Arka uç tür adını bitişik yazar
 * ("soldpage"); ekrandaki tür adları alt çizgilidir ("sold_page").
 */
export function topicCounts(buckets: readonly (readonly [string, number])[]): { topic: TopicInfo; count: number }[] {
  const counts = new Map<Topic, number>();
  for (const [bucket, count] of buckets) {
    const known = TOPICS.find((topic) => topic.buckets.some((name) => name === bucket || name.replace(/_/g, "") === bucket));
    const key = (known ?? TOPICS[TOPICS.length - 1]).key;
    counts.set(key, (counts.get(key) ?? 0) + count);
  }
  return TOPICS.flatMap((topic) => counts.has(topic.key) ? [{ topic, count: counts.get(topic.key)! }] : []);
}

export interface TeamDone { id: string; name: string; count: number; me: boolean }

/**
 * Bugün tamamlanan işleri kişiye göre sayar. Karar tablosu iş başına son kararı tutar; bu yüzden
 * sayı "bugün tamamlanmış ve hâlâ tamamlanmış duran" işlerdir. Sıra: çok bitiren önce, eşitse ada göre.
 */
export function doneByActor(
  rows: readonly { actor: string; action: string; occurred_at: string }[],
  names: ReadonlyMap<string, string>, me: string, dayStart: number,
): TeamDone[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    // Sunucu saati UTC'dir ve bölge eki taşımayabilir.
    const at = Date.parse(/Z$|[+-]\d\d:\d\d$/.test(row.occurred_at) ? row.occurred_at : `${row.occurred_at}Z`);
    if (row.action !== "done" || !Number.isFinite(at) || at < dayStart) continue;
    counts.set(row.actor, (counts.get(row.actor) ?? 0) + 1);
  }
  return [...counts].map(([id, count]) => ({ id, count, me: id === me, name: names.get(id)?.trim() || "Ekip üyesi" }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
}
