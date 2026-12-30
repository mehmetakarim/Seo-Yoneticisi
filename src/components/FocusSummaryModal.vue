<script setup lang="ts">
/**
 * Seans özeti — kısa bir bilanço: kaç iş, ne kadar süre, günün neresindeyiz, hangi konular.
 *
 * Ton kurumsal: puan, rozet, kutlama yok; yalnızca ne olduğu yazıyor.
 */
import { computed } from "vue";
import { useStore } from "../store";
import { topicCounts } from "../topics";
import Icon from "./Icon.vue";
import ModalShell from "./ModalShell.vue";

const store = useStore();
const o = computed(() => store.sessionSummary);
const topics = computed(() => topicCounts(o.value?.buckets ?? []));
const items = computed(() => store.today?.items ?? []);
const doneToday = computed(() => items.value.filter((item) => item.done).length);
const team = computed(() => store.teamDoneToday);

/** Seansın neden bittiği — kullanıcı ne olduğunu bilsin. */
const neden = computed(() => {
  switch (o.value?.ended_reason) {
    case "queue_empty":
      return "Kilitlenecek iş kalmadı.";
    case "time_up":
      return "Planlanan süre doldu.";
    default:
      return "Seansı siz bitirdiniz.";
  }
});
</script>

<template>
  <ModalShell
    :open="!!o"
    label="Seans özeti"
    icon="clock"
    title="Seans bitti"
    :sub="neden"
    :width="480"
    @close="store.sessionSummary = null"
  >
    <div class="sayilar">
      <div class="sayi">
        <span class="k">Biten iş</span>
        <span class="v">{{ o?.done_count ?? 0 }}</span>
        <span v-if="o?.skipped_count" class="alt">{{ o.skipped_count }} atlandı</span>
      </div>
      <div class="sayi">
        <span class="k">Süre</span>
        <span class="v">{{ o?.minutes ?? 0 }} dk</span>
      </div>
      <div v-if="items.length" class="sayi">
        <span class="k">Bugün toplam</span>
        <span class="v">{{ doneToday }}/{{ items.length }}</span>
      </div>
    </div>

    <div v-if="topics.length" class="konular">
      <span v-for="row in topics" :key="row.topic.key" class="konu" :class="`k-${row.topic.key}`">
        <Icon :name="row.topic.icon" :size="13" aria-hidden="true" /> {{ row.topic.label }} <b>{{ row.count }}</b>
      </span>
    </div>

    <p v-if="team.length > 1" class="ekip">
      Ekip bugün:
      <template v-for="(row, i) in team" :key="row.id">{{ i ? " · " : " " }}{{ row.name }} <b>{{ row.count }}</b></template>
    </p>

    <p class="not">Bu seansta ölçülen süreler, listedeki süre tahminlerini gerçek değerine yaklaştırır.</p>

    <template #footer>
      <bl-button variant="secondary" kind="neutral" @bl-click="store.sessionSummary = null">Kapat</bl-button>
      <div style="flex: 1"></div>
      <bl-button @bl-click="store.sessionSummary = null; store.startSession()">Yeni seans</bl-button>
    </template>
  </ModalShell>
</template>

<style scoped>
.sayilar { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 12px; }
.sayi { display: flex; flex-direction: column; gap: 2px; padding: 12px; border-radius: var(--bl-border-radius-l); background: var(--c-panel); }
.k { font-size: var(--bl-font-size-s); color: var(--c-mid); }
.v { font-size: 24px; line-height: 1.2; font-weight: var(--bl-font-weight-semibold); color: var(--c-text); font-variant-numeric: tabular-nums; }
.alt { font-size: var(--bl-font-size-xs); color: var(--c-faint); }
.konular { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.konu { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: var(--bl-border-radius-pill); background: var(--konu-bg); color: var(--konu); font-size: var(--bl-font-size-s); }
.konu b { font-variant-numeric: tabular-nums; }
.ekip { margin: 16px 0 0; font-size: var(--bl-font-size-s); line-height: 1.6; color: var(--c-mid); }
.ekip b { color: var(--c-text); font-variant-numeric: tabular-nums; }
.not { margin: 12px 0 0; font-size: var(--bl-font-size-s); line-height: 1.55; color: var(--c-faint); }
</style>
