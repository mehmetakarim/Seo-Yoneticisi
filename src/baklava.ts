// Baklava (Trendyol) tasarım sistemi: tema değişkenleri, bileşen kaydı, yerel ikonlar ve Türkçe metinler.
import "@trendyol/baklava/dist/themes/default.css";
import "@trendyol/baklava/dist/themes/dark.css";
import { setIconPath, setLocale } from "@trendyol/baklava";

// Baklava ikonları varsayılan olarak CDN'den çeker. Masaüstü uygulaması çevrimdışı da
// çalıştığı için ikonlar pakete gömülür (vite.config.ts → baklavaIcons).
setIconPath(new URL("baklava-icons", document.baseURI).href.replace(/\/$/, ""));
void setLocale("tr");
