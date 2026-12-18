<script setup lang="ts">
import { ref } from "vue";

type Scenario = "initial" | "delta";
type Report = {
  revision: number;
  result: { unchanged: boolean; customers: number; offers: number; lines: number } | null;
  actual: { customers: number; offers: number; lines: number; subtotal: string; won_gross: string };
  actualPeriod: Record<string, string>;
  totals: { label: string; source: string; target: string; difference: string }[];
  daily: { no: string; status: string | null; lineCount: number }[];
  issues: Record<string, string[]>;
  counts: { customers: number; offers: number; lines: number; readyCustomers: number; readyOffers: number; readyLines: number };
};

const report = ref<Report>();
const scenario = ref<Scenario>("initial");
const busy = ref(false);
const error = ref("");
const feedback = ref("");
const money = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const format = (value: string) => money.format(Number(value));
const labels: Record<string, string> = {
  missingCustomers: "Eşleşmeyen müşteri", orphanLines: "Teklifsiz kalem", noSegment: "Segmentsiz teklif",
  invalidLines: "Geçersiz kalem", invalidOffers: "Geçersiz teklif", invalidCustomers: "Geçersiz müşteri",
  numberCollisions: "Çakışan teklif numarası",
};

async function run(mode: Scenario, write = false) {
  busy.value = true;
  feedback.value = write ? "Test veritabanına uygulanıyor…" : "Önizleme hazırlanıyor…";
  error.value = "";
  try {
    const response = await fetch("/__kobidestek/" + mode + "?revision=" + (report.value?.revision ?? 0), { method: write ? "POST" : "GET" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    scenario.value = mode;
    report.value = data;
    feedback.value = write ? "" : (mode === "initial" ? "İlk paket" : "Fark paketi")
      + " önizlendi. Bu adım test veritabanına kayıt yazmadı.";
  } catch (cause) {
    feedback.value = "";
    error.value = cause instanceof Error ? cause.message : "Prova yüklenemedi.";
  } finally {
    busy.value = false;
  }
}

</script>

<template>
  <main>
    <header><strong>Inside Manager</strong><span>İzole test ortamı</span></header>
    <h1>KOBİ Destek aktarım provası</h1>
    <p>Canlı aktarımdan önce müşteri, teklif ve teklif kalemlerinin nasıl taşınacağını ve rapor toplamlarının tutup tutmadığını kontrol edin.</p>
    <p>Kasım 2026 · USD · %20 örnek KDV. Yalnızca sentetik kayıtlar kullanılır.</p>
    <nav aria-label="Aktarım örnekleri">
      <bl-button :variant="!!report && scenario === 'initial' ? 'primary' : 'secondary'" kind="neutral" :disabled="busy" @bl-click="run('initial')">İlk aktarımı önizle</bl-button>
      <bl-button :variant="!!report && scenario === 'delta' ? 'primary' : 'secondary'" kind="neutral" :disabled="busy || !report?.revision" @bl-click="run('delta')">Son farkı önizle</bl-button>
      <bl-button :disabled="busy || !report" @bl-click="run(scenario, true)">Test veritabanına uygula</bl-button>
    </nav>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <p v-if="!report && !busy && !error">Başlamak için ilk aktarımı önizleyin. Sonuçlar burada görünecek.</p>
    <template v-if="report">
      <p>Aktarıma uygun · {{ report.counts.readyCustomers }}/{{ report.counts.customers }} müşteri ·
        {{ report.counts.readyOffers }}/{{ report.counts.offers }} teklif · {{ report.counts.readyLines }}/{{ report.counts.lines }} kalem</p>
      <p v-if="report.result" role="status">
        {{ report.result.unchanged ? "Aynı aktarım. Yeni kayıt oluşmadı." :
          "Tamamlandı. " + report.result.customers + " müşteri, " + report.result.offers + " teklif ve " + report.result.lines + " kalem işlendi." }}
      </p>
      <p>Test veritabanı · Sürüm {{ report.revision }} · {{ report.actual.customers }} müşteri ·
        {{ report.actual.offers }} teklif · {{ report.actual.lines }} kalem</p>
      <section>
        <h2>Parasal mutabakat</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Gösterge</th><th>Kaynak</th><th>Aktarılabilir</th><th>Test veritabanı</th><th>Kaynak farkı</th></tr></thead>
          <tbody><tr v-for="row in report.totals" :key="row.label">
            <th scope="row">{{ row.label }}</th><td>{{ format(row.source) }}</td>
            <td>{{ format(row.target) }}</td><td>{{ format(report.actualPeriod[row.label]) }}</td><td :class="{ difference: Number(row.difference) !== 0 }">{{ format(row.difference) }}</td>
          </tr></tbody>
        </table></div>
        <p>Hedef genel toplamına KDV dahildir. Test veritabanında kazanılan teklif toplamı {{ format(report.actual.won_gross) }} USD.</p>
      </section>
      <section>
        <h2>Aktarım bulguları</h2>
        <ul>
          <li v-for="(entries, key) in report.issues" v-show="entries.length" :key="key">
            {{ labels[key] }} · {{ entries.join(", ") }}
          </li>
        </ul>
      </section>
      <section>
        <h2>Gün sonu raporu önizlemesi</h2>
        <ul><li v-for="row in report.daily" :key="row.no">{{ row.no }} · {{ row.lineCount }} aktif kalem</li></ul>
        <p>Bu önizleme e-posta göndermez.</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; color: #172b35; background: #eaf0f1; font: 16px/1.5 "Segoe UI", sans-serif; }
main { max-width: 880px; margin: 28px auto; padding: 0 20px 25px; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #a9bac0; padding: 8px 0; }
header span { color: #245e65; font-weight: 600; }
h1 { margin: 18px 0 1px; font-size: clamp(1.6rem, 4vw, 2.45rem); }
h2 { font-size: 1.12rem; margin: 0 0 10px; }
p { margin: 8px 0 14px; }
nav { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
button { padding: 8px 12px; border: 1px solid #8fa3a9; border-radius: 6px; background: #fff; color: #172b35; font: inherit; }
button[aria-pressed="true"] { border-color: #245e65; box-shadow: inset 0 -3px #245e65; }
button:disabled { opacity: .55; }
button:focus-visible { outline: 3px solid #b35423; outline-offset: 2px; }
section { border: 1px solid #c5d2d5; border-radius: 8px; background: #fff; padding: 13px 16px; margin: 12px 0; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.table-wrap { overflow-x: auto; }
th, td { border-bottom: 1px solid #c5d2d5; padding: 6px 8px; white-space: nowrap; text-align: right; }
th:first-child { text-align: left; }
.difference, [role="alert"] { color: #a23e16; font-weight: 600; }
ul { padding-left: 22px; margin: 6px 0; }
</style>
