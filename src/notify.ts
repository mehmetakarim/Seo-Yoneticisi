/**
 * Uygulama içi bildirimler: Baklava `bl-notification`.
 *
 * `store.toast(metin, tür)` çağrıları ve ekip mesajı bildirimi buradan geçer; ekranın sağ üstünde,
 * Baklava'nın bildirim kartlarıyla gösterilir. Bileşen App.vue'da bir kez yerleştirilir.
 */
export type NoticeKind = "ok" | "error" | "info" | "warning";
export type NoticeOptions = {
  caption?: string;
  /** Baklava ikon adı; verilmezse türün kendi ikonu kullanılır. */
  icon?: string;
  action?: { label: string; onClick: () => void };
  /** Saniye. Verilmezse türe göre seçilir. */
  duration?: number;
  /** Kendiliğinden kapanmaz; kullanıcı kapatana ya da eylemi seçene kadar durur. */
  permanent?: boolean;
};
type Shown = { remove: () => Promise<boolean> };
type Notifier = HTMLElement & {
  addNotification(props: {
    caption?: string; description: string; icon?: boolean | string; variant?: "info" | "success" | "warning" | "error";
    primaryAction?: { label: string; onClick: (notification: Shown) => void }; duration?: number; permanent?: boolean;
  }): Shown;
};

const variants = { ok: "success", error: "error", info: "info", warning: "warning" } as const;
/** Hata metinleri daha uzun ve okunması gereken şeyler; ekranda daha uzun kalır. */
const durations: Record<NoticeKind, number> = { ok: 4, info: 5, warning: 7, error: 8 };

let notifier: Notifier | null = null;

export function registerNotifier(element: HTMLElement | null) {
  notifier = element as Notifier | null;
}

/** Bildirimi gösterir; kapatmak için bir işlev döndürür (bileşen hazır değilse boş işlev). */
export function notify(text: string, kind: NoticeKind = "info", options: NoticeOptions = {}): () => void {
  // Hatalar çoğu yerde String(error) ile gelir; baştaki teknik "Error:" öneki kullanıcıya bir şey söylemez.
  const description = text.trim().replace(/^Error:\s*/, "");
  if (!notifier || !description) return () => {};
  const shown = notifier.addNotification({
    description, caption: options.caption, variant: variants[kind], icon: options.icon ?? true,
    duration: options.duration ?? durations[kind], permanent: options.permanent,
    primaryAction: options.action && {
      label: options.action.label,
      onClick: (notification) => { options.action?.onClick(); void notification.remove(); },
    },
  });
  return () => { void shown.remove().catch(() => {}); };
}
