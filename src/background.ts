/**
 * Arka planda çalışma (Aşama 5): günlük hatırlatıcı pencere kapalıyken de ulaşabilsin diye
 * uygulama tepside kalır, bilgisayar açılışında başlar ve Windows bildirimi gönderir.
 * Hepsi hatırlatıcı ayarına bağlıdır; hata verirse uygulamanın geri kalanı etkilenmez.
 */
import { invoke } from "@tauri-apps/api/core";
import { backgroundWanted, type ReminderSettings } from "./reminder";

/** Ayarı uygular: kapatınca tepside kal ve (kurulu sürümde) bilgisayar açılışında başla. */
export async function applyBackground(settings: ReminderSettings) {
  const wanted = backgroundWanted(settings);
  await invoke("set_background_mode", { enabled: wanted }).catch(() => {});
  // Geliştirme derlemesi kendini açılışa kaydetmez: kayıt geçici derleme dosyasını gösterirdi.
  if (import.meta.env.DEV) return;
  try {
    const { enable, disable, isEnabled } = await import("@tauri-apps/plugin-autostart");
    if (await isEnabled() !== wanted) await (wanted ? enable() : disable());
  } catch {
    // Açılış kaydı yapılamadıysa hatırlatıcı uygulama açıkken çalışmaya devam eder.
  }
}

/** Ana pencere görünür mü? Okunamazsa görünür sayılır (hatırlatma ekranda çıkar). */
export async function windowVisible(): Promise<boolean> {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return await getCurrentWindow().isVisible();
  } catch {
    return true;
  }
}

/** İşletim sistemi bildirimi gönderir; izin yoksa ya da gönderilemezse false döner. */
export async function systemNotice(title: string, body: string): Promise<boolean> {
  try {
    const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
    if (!await isPermissionGranted() && await requestPermission() !== "granted") return false;
    sendNotification({ title, body });
    return true;
  } catch {
    return false;
  }
}
