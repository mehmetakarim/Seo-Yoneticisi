/**
 * Uygulamanın sayfa kaydı — kenar çubuğu menüsü ve üst şerit başlığı buradan üretilir.
 *
 * Neden: menü öğeleri Sidebar.vue'da, sayfa eşlemesi App.vue'da elle yazılıydı; yeni bir
 * sayfa eklemek iki dosyayı da elden geçirmeyi gerektiriyordu. Artık buraya bir satır yetiyor.
 *
 * `Page` tipi de bu listeden türetiliyor: kayda eklenmemiş bir sayfa anahtarı derlenmez.
 * Bilerek store'a bağımlı DEĞİL (döngüsel import olmasın diye) — duruma göre değişen üst
 * şerit alt metnini App.vue hesaplar.
 */

/**
 * Kenar çubuğu grupları. Menü 3 öğeden 9'a çıktığında düz bir liste "araç kutusu" değil
 * "uzun liste" gibi görünüyordu; başlıklar bunu hiyerarşiye çeviriyor.
 *
 * ⚠️ Grup adı bilinçli olarak "SEO Ayarları" DEĞİL: "Ayarlar" zaten bir sayfa, iki "ayar"
 * kavramı kenar çubuğunda yan yana durunca karışıyor.
 */
/// ⚠️ İlk grubun adı BOŞ (`""`) — Sidebar başlığı `v-if` ile atlıyor. "Bugün" menünün en
/// üstünde tek başına duruyor; "BUGÜN" başlığı altında "Bugün" öğesi gibi bir tekrar olmuyor.
export const GROUPS = ["", "Katalog", "Müşteriler", "Asistan", "Sistem"] as const;
export type Group = (typeof GROUPS)[number];

export interface NavItem {
  /** store.page değeri */
  key: string;
  /** kenar çubuğunda görünen ad */
  label: string;
  /** Icon.vue'daki ikon adı */
  icon: string;
  /** üst şeritteki sayfa başlığı */
  title: string;
  /** üst şeritteki sabit alt metin (duruma bağlı olanları App.vue hesaplar) */
  sub?: string;
  group: Group;
  /**
   * Doluysa bu sayfa menüde ayrı öğe DEĞİL, `parent` ekranının bir sekmesidir. Sayfa anahtarı
   * ve bileşeni aynen durur (kuyruk, asistan ve satır odağı bu anahtarlarla çalışıyor);
   * değişen yalnızca nereden ulaşıldığı.
   */
  parent?: string;
}

export const NAV = [
  // Menünün en üstü: sabah açan kişinin ilk gördüğü ekran. Diğer ekranlar "nerede ne var"
  // sorusuna cevap verir, bu ekran "bugün ne yapayım" sorusuna.
  // Açılış ekranı: "iş nasıl gidiyor" sorusunun cevabı. Görevler hemen altında, "bugün ne yapayım".
  {
    key: "dashboard",
    label: "Yönetim",
    icon: "chartLine",
    title: "Yönetim Ekranı",
    sub: "Ciro, tahmini kâr, hedef ve satış hattı — site siparişlerinden",
    group: "",
  },
  {
    key: "today",
    label: "Görevler",
    icon: "clipboardList",
    title: "Görevler",
    sub: "Bugün dokunulacak işler — en çok kazandıracaklar önce",
    group: "",
  },

  // Yönetim ve Görevler'le aynı düzeyde: "hangi ürüne emek harcarsam kâr artar" sorusunun ekranı.
  // Trafik (Search Console) ile satış ve kârı (siparişler) ürün ürün yan yana koyar.
  {
    key: "profit",
    label: "Kârlılık",
    icon: "trendUp",
    title: "Ürün kârlılığı",
    sub: "Trafik, satış ve kâr tek tabloda — emek nereye harcanmalı",
    group: "",
  },

  { key: "products", label: "Ürünler", icon: "box", title: "Ürünler", group: "Katalog" },

  // Faz İ2: ürün-dışı sayfalar da kataloğun parçası. Üçü de AYNI bileşenle çiziliyor
  // (`CatalogPage`), yalnızca anahtar değişiyor — üç kopya ekran yazmanın sonucu bu
  // projede beş kez ölçüldü: kopyalanan geometri sapıyor.
  // ⚠️ Sıra hacme göre değil, iş çıkarma sırasına göre: kategori az ve etkisi büyük,
  // marka çok ama %20'si Google'da görünüyor, blog en dolu ama meta'sı zaten yazılı.
  {
    key: "categories",
    label: "Kategoriler",
    icon: "gitBranch",
    title: "Kategoriler",
    sub: "Kategori sayfalarının başlık, açıklama ve tanıtım metni",
    group: "Katalog",
  },
  {
    key: "brands",
    label: "Markalar",
    icon: "tag",
    title: "Markalar",
    sub: "Marka sayfalarının başlık, açıklama ve tanıtım metni",
    group: "Katalog",
  },
  {
    key: "blogs",
    // ⚠️ "Blog" değil "İçerikler": IdeaSoft'ta kayıt tipi blog ama kullanıcı için bunlar
    // tek tek yazılar. Panelde de "İçerik" deniyor (`TIP_AD`), iki ad kullanmıyoruz.
    label: "İçerikler",
    icon: "type",
    title: "İçerikler",
    sub: "Blog yazılarının başlık ve açıklaması — tanıtım metni alanı blogda yok",
    group: "Katalog",
  },

  // Katalog'dan HEMEN SONRA: ne sattığınız → kime sattığınız. Site vitrin, asıl satış
  // mail/telefon üzerinden yürüyor ve o taraf bugüne kadar uygulamanın dışındaydı.
  {
    key: "contacts",
    label: "Kişiler",
    icon: "users",
    title: "Müşteriler",
    sub: "Kime ne zaman dönüleceği — sonraki adım tarihi Görevler listesine iş düşürür",
    group: "Müşteriler",
  },

  // Teklif kişiye ait: Kişiler'in hemen altında, aynı grupta.
  {
    key: "quotes",
    label: "Teklifler",
    icon: "fileEdit",
    title: "Teklifler",
    sub: "Katalog fiyatından teklif — marj yalnızca sizde görünür",
    group: "Müşteriler",
  },

  // Satış siteden kapanıyor: sipariş gerçekleşen satış, teklif satış hattı.
  {
    key: "sales",
    label: "Siparişler",
    icon: "cart",
    title: "Siparişler",
    sub: "Siteden gelen siparişler, terk edilen siparişler ve sepetler",
    group: "Müşteriler",
  },

  // SEO tek menü öğesi; altı analiz bu ekranın sekmeleri (`parent`). Menüde yedi ayrı öğe
  // "rapor okuma" davet ediyordu; ekip rapor okumuyor, iş yapıyor. Sekme sırası bilinçli:
  // önce özet, sonra en çok iş çıkaran analiz, sonra sorgu düzeyi analizler.
  {
    key: "overview",
    label: "SEO",
    icon: "search",
    title: "SEO",
    sub: "Arama performansı ve kâr gözüyle SEO raporları",
    group: "",
  },
  {
    key: "opportunities",
    label: "Fırsatlar",
    icon: "search",
    title: "SEO",
    sub: "Konumuna göre düşük tıklama oranı alan ürünler",
    group: "",
    parent: "overview",
  },
  {
    key: "striking",
    label: "Yükselmeye yakın",
    icon: "trendUp",
    title: "SEO",
    sub: "4–20. sıradaki ürün sorguları ve tahmini tıklama potansiyeli",
    group: "",
    parent: "overview",
  },
  {
    key: "decay",
    label: "Düşüşte olanlar",
    icon: "trendDown",
    title: "SEO",
    sub: "Önceki döneme göre trafik veya sıra kaybeden sayfalar",
    group: "",
    parent: "overview",
  },
  {
    key: "cannibal",
    label: "Yarışan sayfalar",
    icon: "split",
    title: "SEO",
    sub: "Aynı sorguda görünürlüğü birden çok sayfaya dağılan sonuçlar",
    group: "",
    parent: "overview",
  },
  {
    key: "eol",
    label: "Satışta olmayanlar",
    icon: "archive",
    title: "SEO",
    sub: "Katalog dışı adreslere gelen arama trafiği ve yönlendirme kararları",
    group: "",
    parent: "overview",
  },
  {
    key: "contentgap",
    label: "İçerik açığı",
    icon: "fileText",
    title: "SEO",
    sub: "Sıralandığınız ama sayfası niyete uymayan aramalar",
    group: "",
    parent: "overview",
  },

  {
    key: "assistant",
    // ⚠️ Kenar çubuğu 190–238px; "Yapay Zekâ Asistanı" oraya sığmayıp iki satıra
    // kırılıyordu ve tek satırlık diğer öğelerin arasında düzeni bozuyordu.
    // Üst şerit başlığı tam adı taşımaya devam ediyor — orada yer var.
    label: "AI Asistanı",
    icon: "message",
    title: "Yapay Zekâ Asistanı",
    sub: "Analiz verinizi konuşarak sorgulayın — asistan hiçbir değişiklik yapmaz",
    group: "Asistan",
  },

  { key: "team", label: "Ekip", icon: "users", title: "Ekip çalışma alanı", group: "Sistem" },
  { key: "settings", label: "Ayarlar", icon: "settings", title: "Ayarlar", sub: "Bağlantılar, iş akışı ve veri yönetimi", group: "Sistem" },
] as const satisfies readonly NavItem[];

export type Page = (typeof NAV)[number]["key"];
export type SettingsTarget = "ideasoft" | "inventory" | "gemini" | "gsc";

/**
 * Kaydın kendi (dar) öğe tipi. `NavItem` ile aynı şekle sahip ama `key` alanı `string`e
 * genişlemiyor — böylece `Sidebar` bir öğeye tıkladığında `store.page` ataması tip güvenli
 * kalıyor. `NavItem` yalnızca kaydın şeklini DOĞRULAMAK için var (`satisfies`).
 */
type NavEntry = (typeof NAV)[number];

export function titleOf(page: Page): string {
  return NAV.find((n) => n.key === page)?.title ?? "";
}

/** Sabit alt başlık; duruma bağlı olanları App.vue hesaplar. */
export function subOf(page: Page): string {
  const item = NAV.find((n) => n.key === page);
  return item && "sub" in item ? item.sub : "";
}

/**
 * Analiz verisi gösteren araç ekranları. Asistan "hangi ekranın verisiyle konuşuyorum"
 * sorusunu buradan cevaplıyor; Genel Bakış listede YOK çünkü orada satır verisi değil özet var.
 */
export const TOOL_PAGES: readonly Page[] = [
  "opportunities",
  "striking",
  "cannibal",
  "decay",
  "eol",
];

/** Sekme olan sayfanın bağlı olduğu menü öğesi; kendisi menü öğesiyse kendisi. */
export function rootOf(page: Page): Page {
  const item = NAV.find((n) => n.key === page);
  return item && "parent" in item ? (item.parent as Page) : page;
}

/** Bir menü öğesinin sekmeleri: önce kendisi, sonra ona bağlı sayfalar. Sekmesi yoksa boş. */
export function tabsOf(page: Page): { key: Page; label: string }[] {
  const root = rootOf(page);
  const children = NAV.filter((n) => "parent" in n && n.parent === root);
  if (!children.length) return [];
  return [{ key: root, label: "Özet" }, ...children.map((n) => ({ key: n.key as Page, label: n.label as string }))];
}

/** Kenar çubuğu için: boş grup çizilmesin diye yalnızca öğesi olanlar döner. Sekmeler menüde yok. */
export function groupedNav(): { group: Group; items: NavEntry[] }[] {
  return GROUPS.map((group) => ({
    group,
    items: NAV.filter((n): n is NavEntry => n.group === group && !("parent" in n)),
  })).filter((g) => g.items.length > 0);
}
