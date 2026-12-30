/**
 * Açılış animasyonu: arayüzün tel kafes olarak çizilip gerçek ekrana oturduğu kısa giriş.
 * Uygulama her açıldığında ve tepsiden geri getirildiğinde oynar; tercih bu cihaza kaydedilir
 * (ekiple paylaşılmaz).
 */
import { ref } from "vue";

export const INTRO_ENABLED_KEY = "startup-intro";
type Store = Pick<Storage, "getItem" | "setItem">;

export function introEnabled(storage: Store): boolean {
  return storage.getItem(INTRO_ENABLED_KEY) !== "0";
}

export function setIntroEnabled(storage: Store, enabled: boolean) {
  storage.setItem(INTRO_ENABLED_KEY, enabled ? "1" : "0");
}

/** Ayarlar'daki "Önizle" düğmesi bu sayacı artırır; animasyon bileşeni izler. */
export const introPreview = ref(0);
