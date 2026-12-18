<script setup lang="ts">
/**
 * Açılış bakım kontrolü — uygulama açılırken neyin bayat ya da bozuk olduğunu söyler.
 *
 * 🔴 **Sorun yoksa hiçbir şey göstermez.** Yolunda giden satırlar ekrana gelmez; yalnızca
 * sorunlu olanların her biri bir Baklava bildirimi olur ve kullanıcı kapatana ya da
 * düğmesine basana kadar durur. Her açılışta kapatılması gereken bir pencere, üçüncü
 * açılışta okunmadan kapatılır; bir uyarı ancak **nadir** olduğunda uyarıdır.
 *
 * ⚠️ Sihirbaz (`SetupWizard`) açıkken hiç denetlenmiyor: taze kurulumda her şey zaten bayat.
 *
 * ⚠️ Denetimler ve eylemler `HealthPanel`de; burada yalnızca sonucun nasıl gösterileceği var.
 * Tam liste Ayarlar → Bakım'da duruyor.
 */
import { ref } from "vue";
import { useStore } from "../store";
import { notify } from "../notify";
import { teamReachable, teamUser } from "../teamConnection";
import HealthPanel from "./HealthPanel.vue";
import type { HealthCheck } from "../types";

const store = useStore();
const panel = ref<InstanceType<typeof HealthPanel> | null>(null);

/** Ekrandaki bildirimler: satır anahtarı → kapatma işlevi. */
const shown = new Map<string, () => void>();
/**
 * Bu oturumda gösterilmiş sorunlar (anahtar + durum + ayrıntı). Denetim, bağlantı durumu
 * değiştikçe yeniden koşar; kullanıcının kapattığı aynı uyarı tekrar tekrar açılmasın.
 */
const seen = new Set<string>();

function signature(check: HealthCheck) {
  return `${check.key}|${check.state}|${check.detail}`;
}

async function run(check: HealthCheck) {
  shown.delete(check.key);
  await panel.value?.calistir(check);
  // Ayarlar'a götüren eylem bir şeyi düzeltmez; "güncel" demek yanlış olur.
  if (check.action === "open_settings") return;
  if (!panel.value?.sorunlu.some((item) => item.key === check.key)) notify(`${check.label} güncel.`, "ok");
}

function show() {
  const problems = panel.value?.sorunlu ?? [];
  for (const [key, close] of shown) {
    if (problems.some((check) => check.key === key && seen.has(signature(check)))) continue;
    close();
    shown.delete(key);
  }
  for (const check of problems) {
    if (seen.has(signature(check))) continue;
    seen.add(signature(check));
    shown.get(check.key)?.();
    // Bayat satırın ayrıntısı çoğu zaman yalnızca bir tarihtir; tek başına bir şey söylemez.
    const text = /^\d/.test(check.detail) ? `Son güncelleme ${check.detail}. Yenilenmesi gerekiyor.` : check.detail;
    shown.set(check.key, notify(text, check.state === "error" ? "error" : "warning", {
      caption: check.label,
      permanent: true,
      action: check.action
        ? { label: panel.value?.actionLabel(check.action) ?? "Aç", onClick: () => void run(check) }
        : undefined,
    }));
  }
}
</script>

<template>
  <HealthPanel v-if="!store.setupOpen && (!teamUser || teamReachable === true)" ref="panel" headless @done="show" />
</template>
