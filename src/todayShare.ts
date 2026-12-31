/**
 * Görevlerin kişiye dağıtımı (Kanzo #523) — saf kurallar; ağ ve uygulama durumu okumaz.
 *
 * Ekip kuyruğu geniş bir aday havuzudur. Her üye o gün rolüne uyan işlerden günlük sayısı
 * kadarını alır; alınan iş başkasının listesinde görünmez. Kimin neyi aldığını sunucu tutar
 * (`team_claim_today`); burası aday sırasını ve ekranda gösterilecek payı hesaplar.
 */
import type { QueueItem } from "./types";
import { topicOfBucket } from "./topics.ts";

/** Üyenin görev rolü: satış (sepet, müşteri), içerik (ürün, fiyat, içerik, SEO) ya da ikisi. */
export type TaskRole = "sales" | "content" | "all";
export type Track = Exclude<TaskRole, "all">;

export const DEFAULT_DAILY_TASKS = 15;
export const MAX_DAILY_TASKS = 60;
export const TASK_ROLES: { key: TaskRole; label: string; hint: string }[] = [
  { key: "all", label: "Satış ve içerik", hint: "Her konudan iş alır" },
  { key: "sales", label: "Satış", hint: "Terk edilen sepet ve müşteri işleri" },
  { key: "content", label: "İçerik", hint: "Ürün, alış fiyatı, içerik fikri ve SEO işleri" },
];
export const taskRoleLabel = (role: TaskRole) => TASK_ROLES.find((entry) => entry.key === role)?.label ?? TASK_ROLES[0].label;
export const isTaskRole = (value: unknown): value is TaskRole => value === "sales" || value === "content" || value === "all";

/** İşin hangi role düştüğü: bekleyen insan satışın, sayfa ve veri içeriğin işidir. */
export function trackOf(item: Pick<QueueItem, "bucket">): Track {
  const topic = topicOfBucket(item.bucket).key;
  return topic === "sales" || topic === "customer" ? "sales" : "content";
}

export const shareKey = (reference: QueueItem["reference"]) => `${reference.kind}\n${reference.ref}`;

/**
 * Pay alma sırası: her iş türünün en değerlisi önce, sonra ikincileri… Havuz değer sırasında
 * gelir; yalnızca değere bakılsaydı günün tamamı tek türle (örneğin on beş SEO işi) dolabilirdi.
 */
export function claimOrder<T extends Pick<QueueItem, "bucket">>(pool: readonly T[]): T[] {
  const seen = new Map<string, number>();
  return pool
    .map((item, index) => {
      const rank = seen.get(item.bucket) ?? 0;
      seen.set(item.bucket, rank + 1);
      return { item, index, rank };
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

export interface ShareCandidate { kind: string; reference: string; track: Track; done: boolean }

/** Sunucuya gönderilen aday listesi. Tamamlananlar da gider: alınmaz ama elde tutulur. */
export function shareCandidates(pool: readonly QueueItem[], limit = 400): ShareCandidate[] {
  return claimOrder(pool).slice(0, limit).map((item) => ({
    kind: item.reference.kind, reference: item.reference.ref, track: trackOf(item), done: item.done,
  }));
}

/** Sunucunun bildirdiği dağıtım: kimin hangi işi aldığı ve bu üyenin ayarı. */
export interface ShareState {
  day: string;
  role: TaskRole;
  daily: number;
  /** Bu üyenin aldığı işler. */
  mine: string[];
  /** Başkalarının aldığı işler. */
  taken: string[];
  /** Bu üyenin teklif sahibi olduğu müşteri işleri (Kanzo #561); eski kayıtlarda yok. */
  owned?: string[];
}

export interface TodayShare {
  items: QueueItem[];
  role: TaskRole;
  daily: number;
  /** Dağıtım sunucudan mı geldi? false ise liste yerelde tahmin edildi (bağlantı yok ya da yalnızca okuma yetkisi). */
  confirmed: boolean;
  /** Rolüne uyan, kimseye verilmemiş ve yapılmamış kaç iş daha var. Sıfırsa havuz tükenmiştir. */
  spare: number;
  /** Listedeki işlerden bu üyenin teklif sahibi olduğu için ona gelenlerin anahtarları. */
  owned: string[];
}

/**
 * Havuzdan bu üyenin listesini çıkarır. Dağıtım biliniyorsa yalnızca üyenin aldığı işler
 * gösterilir; bilinmiyorsa rolüne uyan en değerli işler günlük sayı kadar gösterilir.
 */
export function shareOf(pool: readonly QueueItem[], state: ShareState | null, day: string): TodayShare {
  const current = state && state.day === day ? state : null;
  const role = state?.role ?? "all";
  const daily = state?.daily ?? DEFAULT_DAILY_TASKS;
  const fits = (item: QueueItem) => role === "all" || trackOf(item) === role;
  if (!current) {
    const items = new Set(claimOrder(pool.filter(fits)).slice(0, daily));
    return { items: pool.filter((item) => items.has(item)), role, daily, confirmed: false, owned: [],
      spare: pool.filter((item) => fits(item) && !item.done && !items.has(item)).length };
  }
  const mine = new Set(current.mine);
  const taken = new Set(current.taken);
  return {
    items: pool.filter((item) => mine.has(shareKey(item.reference))), role, daily, confirmed: true,
    owned: (current.owned ?? []).filter((key) => mine.has(key)),
    spare: pool.filter((item) => fits(item) && !item.done && !mine.has(shareKey(item.reference)) && !taken.has(shareKey(item.reference))).length,
  };
}

/** Ekip takibi satırı: üyenin bugünkü payı ve tamamladığı iş. */
export interface TeamProgress {
  id: string;
  name: string;
  me: boolean;
  role: TaskRole;
  daily: number;
  assigned: number;
  done: number;
}

/**
 * Üye listesini tamamlanan iş sayılarıyla birleştirir. İş almamış ve bitirmemiş, günlük sayısı
 * sıfır olan üyeler (yalnızca izleyenler) listeye girmez. Sıra: çok bitiren önce, eşitse ada göre.
 */
export function teamProgress(
  members: readonly { id: string; name: string; role: TaskRole; daily: number; assigned: number }[],
  done: ReadonlyMap<string, number>, me: string,
): TeamProgress[] {
  return members
    .map((member) => ({ ...member, me: member.id === me, done: done.get(member.id) ?? 0 }))
    .filter((member) => member.daily > 0 || member.assigned > 0 || member.done > 0)
    .sort((a, b) => b.done - a.done || a.name.localeCompare(b.name, "tr"));
}
