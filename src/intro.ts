/**
 * Açılış animasyonu: arayüzün tel kafes olarak çizilip gerçek ekrana oturduğu kısa giriş.
 * Günde yalnızca ilk açılışta oynar; tercih bu cihaza kaydedilir (ekiple paylaşılmaz).
 */
import { ref } from "vue";

export const INTRO_ENABLED_KEY = "startup-intro";
export const INTRO_DAY_KEY = "startup-intro-day";

type Store = Pick<Storage, "getItem" | "setItem">;

/** Yerel takvim günü; animasyon gece yarısından sonraki ilk açılışta yeniden oynar. */
export function introDay(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function introEnabled(storage: Store): boolean {
  return storage.getItem(INTRO_ENABLED_KEY) !== "0";
}

export function setIntroEnabled(storage: Store, enabled: boolean) {
  storage.setItem(INTRO_ENABLED_KEY, enabled ? "1" : "0");
}

/** Açık mı ve bugün henüz oynamadı mı? */
export function introDue(storage: Store, now: Date): boolean {
  return introEnabled(storage) && storage.getItem(INTRO_DAY_KEY) !== introDay(now);
}

export function markIntroPlayed(storage: Store, now: Date) {
  storage.setItem(INTRO_DAY_KEY, introDay(now));
}

/** Ayarlar'daki "Önizle" düğmesi bu sayacı artırır; animasyon bileşeni izler. */
export const introPreview = ref(0);
