/**
 * İçerik fikirleri — "sitede hangi sayfayı açarsak kâr artar?"
 *
 * Search Console raporundaki içerik açıkları (sıralanıyoruz ama sayfa aramaya uymuyor) ile
 * satış verisini birleştirir: aramanın ilgili olduğu ürünler ne kadar kâr getirdiyse fikir o
 * kadar öne geçer. Çıktı Görevler ekranına iş olarak düşer; "Aç" oluşturma penceresini
 * önerilen başlıkla açar.
 *
 * Saf modül: ağ ya da uygulama durumu okumaz, bütün girdiler parametredir.
 */

export type IdeaKind = "category" | "brand" | "blog";

/** Rust `SharedTodayContentIdea` ile birebir. */
export interface ContentIdea {
  /** Arama sorgusu — karar kaydının anahtarı (`query` türü). */
  query: string;
  kind: IdeaKind;
  /** Oluşturma penceresine yazılacak önerilen ad. */
  title: string;
  impressions: number;
  position: number;
  /** Şu an bu aramada sıralanan sayfa türü: "product", "home"… Bilinmiyorsa "". */
  ranking: string;
  /** Aramanın ilgili olduğu katalog ürünü sayısı ve bunlardan dönemde satanlar. */
  products: number;
  sellers: number;
  /** İlgili ürünlerin dönemdeki tahmini kârı (USD) ve KDV'siz geliri (TL). */
  profit: number;
  revenue: number;
  /** Satışa bakılan gün sayısı. */
  days: number;
}

export interface IdeaGap { query: string; page: string; page_kind: string; impressions: number; position: number }
export interface IdeaNavigational { query: string; impressions: number; position: number }
export interface IdeaProduct { sku: string; name: string; brand?: string | null; category?: string | null }
export interface IdeaMoney { sku: string; qty: number; revenue: number; profit: number | null }
export interface IdeaPage { kind: string; name: string }

/** Bu gösterimin altındaki arama fikir üretmez (rapordaki gürültü eşiğiyle aynı). */
export const IDEA_MIN_IMPRESSIONS = 50;
/** Kategori önermek için aramanın en az bu kadar katalog ürünüyle ilgili olması gerekir. */
export const IDEA_MIN_CATEGORY_PRODUCTS = 2;
/** Görevler'e gönderilen en fazla fikir; günlük sayıyı kuyruk sınırlar. */
export const IDEA_LIMIT = 12;

/** Bilgi arayan sorguların belirteçleri — `content_gap.rs` içindeki listeyle aynı. */
const INFO = new Set([
  "nedir", "nasil", "ne", "ise", "yarar", "farki", "farklari", "hangi", "mi", "midir", "kurulumu",
  "ayarlari", "anlami", "avantajlari", "dezavantajlari", "onerisi", "rehber", "karsilastirma", "vs",
  "alinir", "kullanimi", "cesitleri", "turleri", "secilir", "yapilir", "calisir", "kullanilir",
]);

const FOLD: Record<string, string> = { "ı": "i", "ş": "s", "ğ": "g", "ü": "u", "ö": "o", "ç": "c" };
export function ideaTokens(text: string): string[] {
  return text.toLocaleLowerCase("tr").replace(/[ışğüöç]/g, (ch) => FOLD[ch])
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Çoğul ve ek farkını tolere eder: "monitör" ↔ "monitörler". Kısa kelimede tam eşleşme aranır. */
const same = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
const covers = (haystack: readonly string[], needles: readonly string[]) =>
  needles.every((needle) => haystack.some((word) => same(word, needle)));

/** Model ya da stok kodu: uzun sayı ("5430") ya da harf-rakam karışık kod ("21sr006rtx"). "3d" kod değildir. */
const isCode = (token: string) => /\d/.test(token) && (token.length >= 4 || (/^\d+$/.test(token) && token.length >= 3));

/** Sitenin kendi adı: `https://www.ornek.com/…` → "ornek". */
function siteName(url: string): string {
  const host = /^https?:\/\/([^/]+)/.exec(url)?.[1]?.toLowerCase().replace(/^www\./, "") ?? "";
  return host.split(".")[0] ?? "";
}
/** Kendi adımızı (ya da başını) arayan bizi zaten buldu; yazılacak sayfa yok. */
const ownName = (joined: string, site: string) =>
  !!site && (joined.startsWith(site) || (joined.length >= 5 && site.startsWith(joined)));

const capitalize = (text: string) => text.trim().split(/\s+/)
  .map((word) => word.charAt(0).toLocaleUpperCase("tr") + word.slice(1)).join(" ");

export function contentIdeas(input: {
  gaps: readonly IdeaGap[];
  navigational: readonly IdeaNavigational[];
  products: readonly IdeaProduct[];
  money: readonly IdeaMoney[];
  pages: readonly IdeaPage[];
  days: number;
}): ContentIdea[] {
  const catalog = input.products.map((product) => ({
    sku: product.sku.trim().toLocaleLowerCase("tr"),
    words: ideaTokens(`${product.name} ${product.brand ?? ""} ${product.category ?? ""}`),
  }));
  const money = new Map(input.money.map((row) => [row.sku.trim().toLocaleLowerCase("tr"), row]));
  const pageWords = (kind: string) => input.pages.filter((page) => page.kind === kind).map((page) => ideaTokens(page.name));
  const categories = pageWords("category");
  const blogs = pageWords("blog");
  const brandPages = new Set(pageWords("brand").map((words) => words.join("")));
  // Katalogdaki markalar: boşluksuz biçim → ekranda görünen ad.
  const brands = new Map<string, string>();
  for (const product of input.products) {
    const name = (product.brand ?? "").trim();
    if (name) brands.set(ideaTokens(name).join(""), name);
  }

  const related = (core: readonly string[]) => {
    let products = 0, sellers = 0, profit = 0, revenue = 0;
    for (const product of catalog) {
      if (!covers(product.words, core)) continue;
      products++;
      const sale = money.get(product.sku);
      if (!sale || sale.qty <= 0) continue;
      sellers++;
      revenue += sale.revenue;
      profit += sale.profit ?? 0;
    }
    return { products, sellers, profit, revenue };
  };

  const ideas = new Map<string, ContentIdea>();
  const add = (idea: ContentIdea) => {
    // Aynı arama birden çok sayfayla sıralanabilir; başlığı aynı olan tek fikirdir, gösterimi
    // yüksek olan kalır.
    const key = `${idea.kind}:${ideaTokens(idea.title).join(" ")}`;
    const known = ideas.get(key);
    if (!known || idea.impressions > known.impressions) ideas.set(key, idea);
  };

  for (const gap of input.gaps) {
    if (gap.impressions < IDEA_MIN_IMPRESSIONS) continue;
    const words = ideaTokens(gap.query);
    const core = words.filter((word) => !INFO.has(word));
    // Kod içeren arama tek bir ürünü arıyor; ona yeni sayfa değil, ürün sayfası gerekir.
    if (!core.length || core.some(isCode) || ownName(core.join(""), siteName(gap.page))) continue;
    const asks = core.length < words.length;
    const figures = related(core);
    const base = {
      query: gap.query, impressions: gap.impressions, position: gap.position, ranking: gap.page_kind,
      ...figures, days: input.days,
    };
    const brand = brands.get(core.join(""));
    if (brand && !asks) {
      if (!brandPages.has(core.join(""))) add({ ...base, kind: "brand", title: brand });
      continue;
    }
    const hasCategory = categories.some((name) => covers(name, core));
    if (!asks && !hasCategory) {
      // Satmadığımız bir konuya kategori açılmaz; kendi adımız ve rakip adları da burada elenir.
      if (figures.products >= IDEA_MIN_CATEGORY_PRODUCTS) add({ ...base, kind: "category", title: capitalize(gap.query) });
      continue;
    }
    if (!figures.products || blogs.some((name) => covers(name, core))) continue;
    add({ ...base, kind: "blog", title: asks ? capitalize(gap.query) : `${capitalize(gap.query)} Rehberi: Nasıl Seçilir?` });
  }

  // Yalnızca marka adıyla yapılan aramalar raporda ayrı durur; marka sayfası hiç yoksa açılır.
  for (const row of input.navigational) {
    if (row.impressions < IDEA_MIN_IMPRESSIONS) continue;
    const key = ideaTokens(row.query).join("");
    const brand = brands.get(key);
    if (!brand || brandPages.has(key)) continue;
    add({
      query: row.query, kind: "brand", title: brand, impressions: row.impressions, position: row.position,
      ranking: "", ...related(ideaTokens(brand)), days: input.days,
    });
  }

  // "Thinkvision monitör" varken "Lenovo Thinkvision monitör" ayrı iş değildir: genel olan kalır.
  const all = [...ideas.values()].map((idea) => ({ idea, words: ideaTokens(idea.title) }));
  const kept = all.filter((a) => !all.some((b) => b !== a && b.idea.kind === a.idea.kind
    && b.words.length < a.words.length && covers(a.words, b.words))).map((row) => row.idea);
  return kept
    .sort((a, b) => b.profit - a.profit || b.revenue - a.revenue || b.impressions - a.impressions || a.query.localeCompare(b.query, "tr"))
    .slice(0, IDEA_LIMIT);
}
