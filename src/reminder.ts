/**
 * Günlük görev hatırlatıcısı (Aşama 5): kullanıcı o gün hiç iş tamamlamadıysa, belirlenen saatten
 * sonra tam ekran hatırlatma çıkar. Karar mantığı saftır; ayar ve durum bu cihazda saklanır
 * (hatırlatma kişisel bir tercih, ekiple paylaşılmaz).
 */
export interface ReminderSettings {
  enabled: boolean;
  /** İlk hatırlatmanın saati, "SS:DD". */
  time: string;
  /** "Sonra hatırlat" dendiğinde kaç dakika sonra yeniden çıkacağı. */
  snoozeMinutes: number;
  /** Günde en çok kaç kez çıkacağı. */
  maxPerDay: number;
  /** Cumartesi ve pazar çıkmasın. */
  weekdaysOnly: boolean;
  /**
   * Pencere kapalıyken de hatırlat: pencereyi kapatmak uygulamayı tepsiye gizler, uygulama
   * bilgisayar açılışında başlar ve hatırlatma Windows bildirimi olarak gelir.
   */
  background: boolean;
}
export const REMINDER_DEFAULTS: ReminderSettings = { enabled: true, time: "10:00", snoozeMinutes: 60, maxPerDay: 3, weekdaysOnly: true, background: true };

/** `day`: durumun ait olduğu yerel gün (YYYY-AA-GG); gün değişince sayaç sıfırdan başlar. */
export interface ReminderState { day: string; shown: number; snoozedUntil: number }

export const localDay = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

/** Geçersiz saat metni 10:00 sayılır. */
export function minutesOf(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hours = Number(match?.[1]), minutes = Number(match?.[2]);
  return match && hours < 24 && minutes < 60 ? hours * 60 + minutes : 600;
}

export function normalizeSettings(raw: Partial<ReminderSettings> | null | undefined): ReminderSettings {
  const whole = (value: unknown, fallback: number, min: number, max: number) =>
    Number.isFinite(Number(value)) && value !== null && value !== "" ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback;
  const time = typeof raw?.time === "string" && /^\d{1,2}:\d{2}$/.test(raw.time.trim()) ? raw.time.trim() : REMINDER_DEFAULTS.time;
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : REMINDER_DEFAULTS.enabled,
    time,
    snoozeMinutes: whole(raw?.snoozeMinutes, REMINDER_DEFAULTS.snoozeMinutes, 5, 480),
    maxPerDay: whole(raw?.maxPerDay, REMINDER_DEFAULTS.maxPerDay, 1, 10),
    weekdaysOnly: typeof raw?.weekdaysOnly === "boolean" ? raw.weekdaysOnly : REMINDER_DEFAULTS.weekdaysOnly,
    background: typeof raw?.background === "boolean" ? raw.background : REMINDER_DEFAULTS.background,
  };
}

/** Veri okumadan önce bakılan ucuz koşullar: açık mı, saati geldi mi, bugünkü hakkı doldu mu. */
export function reminderWindowOpen(now: Date, settings: ReminderSettings, state: ReminderState | null): boolean {
  if (!settings.enabled) return false;
  if (settings.weekdaysOnly && (now.getDay() === 0 || now.getDay() === 6)) return false;
  if (now.getHours() * 60 + now.getMinutes() < minutesOf(settings.time)) return false;
  const today = state?.day === localDay(now) ? state : null;
  if (today && (today.shown >= settings.maxPerDay || now.getTime() < today.snoozedUntil)) return false;
  return true;
}

/**
 * Hatırlatma şimdi çıkmalı mı? `ownDone`: kullanıcının bugün tamamladığı iş, `open`: bekleyen iş,
 * `busy`: odak seansı açık ya da kullanıcı zaten hatırlatmaya bakıyor.
 */
/** Arka planda çalışma yalnızca hatırlatıcı açıkken anlamlıdır. */
export const backgroundWanted = (settings: ReminderSettings) => settings.enabled && settings.background;

export function reminderDue(
  now: Date, settings: ReminderSettings, state: ReminderState | null,
  facts: { ownDone: number; open: number; busy: boolean },
): boolean {
  return reminderWindowOpen(now, settings, state) && !facts.busy && facts.ownDone === 0 && facts.open > 0;
}

/** Hatırlatma gösterildi: bugünkü sayaç artar. */
export const shownState = (now: Date, state: ReminderState | null): ReminderState =>
  ({ day: localDay(now), shown: (state?.day === localDay(now) ? state.shown : 0) + 1, snoozedUntil: 0 });
/** Hatırlatma kapatıldı: erteleme süresi dolana kadar yeniden çıkmaz. */
export const snoozedState = (now: Date, state: ReminderState | null, settings: ReminderSettings): ReminderState =>
  ({ day: localDay(now), shown: state?.day === localDay(now) ? state.shown : 0, snoozedUntil: now.getTime() + settings.snoozeMinutes * 60_000 });

// --- Cihazda saklama --------------------------------------------------------------------
const SETTINGS_KEY = "daily-reminder-settings";
const STATE_KEY = "daily-reminder-state";
const OWN_DONE_KEY = "daily-reminder-own-done";
const read = <T>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
};
export const loadReminderSettings = () => normalizeSettings(read<Partial<ReminderSettings>>(SETTINGS_KEY));
export function saveReminderSettings(settings: ReminderSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
}
export const loadReminderState = () => read<ReminderState>(STATE_KEY);
export function saveReminderState(state: ReminderState) { localStorage.setItem(STATE_KEY, JSON.stringify(state)); }
/** Bu cihazda bugün bir iş "yapıldı" işaretlendi; eşitleme beklerken de hatırlatma çıkmasın. */
export function markOwnDone(now = new Date()) { localStorage.setItem(OWN_DONE_KEY, localDay(now)); }
export const ownDoneMarked = (now = new Date()) => localStorage.getItem(OWN_DONE_KEY) === localDay(now);
