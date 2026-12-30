<script setup lang="ts">
/**
 * Odak ekranı — seans açıkken Görevler listesinin yerini alır (Aşama 4).
 *
 * Eskiden seans yalnızca üst şeritte ince bir çubuktu; kullanıcı "güzel bir özellik ancak
 * kullanışlı değil, bir esprisi yok" dedi. Burada tek iş büyük bir kartta durur; yanında günün
 * ilerlemesi ve ekibin bugün bitirdiği işler görünür.
 *
 * Ton kurumsal: puan, rozet, kutlama yok. Gösterilen yalnızca ilerleme, süre ve ekip.
 * İş başka ekranda yapıldığı için ("Aç") üst şeritteki çubuk o ekranlarda kalır.
 */
import { computed, onMounted } from "vue";
import { useStore } from "../../store";
import { teamTodayMode, teamTodayScope, teamTodaySync, todayLocalDay } from "../../teamToday";
import { BUCKET_LABEL } from "../../buckets";
import { topicOfBucket } from "../../topics";
import Icon from "../Icon.vue";

const store = useStore();
const s = computed(() => store.session);
const it = computed(() => s.value?.locked ?? null);
const topic = computed(() => topicOfBucket(it.value?.bucket ?? ""));
const canSet = computed(() => !teamTodayMode() || (!!teamTodayScope() && teamTodaySync.value.scope === teamTodayScope() && teamTodaySync.value.canEdit));

onMounted(() => { void store.loadTeamDoneToday(); });

const remaining = computed(() => (s.value?.planned_minutes ?? 0) * 60 - store.sessionElapsed);
const timeUp = computed(() => remaining.value <= 0);
const clock = computed(() => {
  const total = Math.abs(remaining.value);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
});
/** Bu işte geçen dakika; `sessionElapsed` saniyede bir değiştiği için kendiliğinden tazelenir. */
const onItem = computed(() => {
  void store.sessionElapsed;
  if (!it.value) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(it.value.started_at).getTime()) / 60000));
});

const items = computed(() => store.today?.items ?? []);
const total = computed(() => items.value.length);
const done = computed(() => items.value.filter((item) => item.done).length);
const RING = 2 * Math.PI * 34;
const dash = computed(() => `${total.value ? (done.value / total.value) * RING : 0} ${RING}`);
/** Sıradaki işler: bugünün listesinde bitmemiş ve şu an kilitli olmayanlar. */
const upcoming = computed(() => items.value
  .filter((item) => !item.done && !(item.reference.kind === it.value?.kind && item.reference.ref === it.value?.reference))
  .slice(0, 2));

const team = computed(() => store.teamDoneToday);
const teamTotal = computed(() => team.value.reduce((sum, row) => sum + row.count, 0));
const teamMax = computed(() => Math.max(1, ...team.value.map((row) => row.count)));

function tomorrow(): string {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  return todayLocalDay(day);
}
</script>

<template>
  <div class="odak om-scroll">
    <div class="ust">
      <div class="saat" :class="{ doldu: timeUp }">
        <Icon :name="timeUp ? 'check' : 'clock'" :size="18" aria-hidden="true" />
        <span class="sn">{{ clock }}</span>
        <span class="saat-not">{{ timeUp ? `süre doldu · ${s?.break_minutes} dakika mola verebilirsiniz` : `kaldı · ${s?.planned_minutes} dakikalık seans` }}</span>
      </div>
      <div class="ust-dugme">
        <bl-button variant="secondary" kind="neutral" @bl-click="store.sessionList = true">Listeye dön</bl-button>
        <bl-button variant="secondary" kind="neutral" :disabled="store.sessionBusy" @bl-click="store.endSession('stopped')">Seansı bitir</bl-button>
      </div>
    </div>

    <div class="govde">
      <section v-if="it" class="kart" :class="`k-${topic.key}`" aria-label="Üzerinde çalışılan iş">
        <header class="kart-bas">
          <Icon :name="topic.icon" :size="16" aria-hidden="true" />
          <span class="kart-konu">{{ topic.label }}<template v-if="topic.buckets.length > 1"> · {{ BUCKET_LABEL[it.bucket] }}</template></span>
          <span class="kart-sira">{{ (s?.done_count ?? 0) + (s?.skipped_count ?? 0) + 1 }}. iş<template v-if="onItem"> · bu işte {{ onItem }} dk</template></span>
        </header>
        <div class="kart-ic">
          <h2 class="kart-baslik">{{ it.title }}</h2>
          <p class="kart-neden">{{ it.reason }}</p>
          <div class="kart-dugme">
            <bl-button icon="check" :disabled="!canSet || store.sessionBusy" :loading="store.sessionBusy" @bl-click="store.resolveSessionItem('done')">Yapıldı</bl-button>
            <bl-button variant="secondary" icon="external_link" @bl-click="store.openQueueItem(it.page, it.focus_id)">Aç</bl-button>
            <bl-button variant="secondary" kind="neutral" :disabled="store.sessionBusy" v-tip="'Bu seansta atla — iş listede kalır'" @bl-click="store.resolveSessionItem('skipped')">Atla</bl-button>
            <bl-button variant="tertiary" kind="neutral" :disabled="!canSet || store.sessionBusy" @bl-click="store.resolveSessionItem('dismissed', tomorrow())">Yarına ertele</bl-button>
          </div>
        </div>
        <footer v-if="upcoming.length" class="kart-alt">
          <span class="alt-etiket">Sırada</span>
          <span v-for="next in upcoming" :key="`${next.reference.kind}:${next.reference.ref}`" class="alt-is" :title="next.title">{{ next.title }}</span>
        </footer>
      </section>
      <section v-else class="kart bos">
        <Icon name="check" :size="22" aria-hidden="true" />
        <p>Kilitlenecek iş kalmadı.</p>
      </section>

      <aside class="yan">
        <div class="kutu halka-kutu">
          <svg class="halka" viewBox="0 0 80 80" role="img" :aria-label="`Bugün ${total} işten ${done} tanesi bitti`">
            <circle cx="40" cy="40" r="34" class="halka-iz" />
            <circle cx="40" cy="40" r="34" class="halka-dolu" :stroke-dasharray="dash" transform="rotate(-90 40 40)" />
            <text x="40" y="45" text-anchor="middle" class="halka-yazi">{{ done }}/{{ total }}</text>
          </svg>
          <div>
            <p class="kutu-baslik">Bugünün işleri</p>
            <p class="kutu-not">
              <template v-if="store.sessionStreak > 1">Bu seansta art arda {{ store.sessionStreak }} iş bitti</template>
              <template v-else-if="s?.done_count">Bu seansta {{ s.done_count }} iş bitti</template>
              <template v-else>Bu seansta henüz biten iş yok</template>
            </p>
          </div>
        </div>

        <div v-if="team.length" class="kutu">
          <p class="kutu-not ekip-bas">Ekip bugün · {{ teamTotal }} iş</p>
          <div class="ekip">
            <template v-for="row in team" :key="row.id">
              <span class="ekip-ad" :class="{ ben: row.me }" :title="row.name">{{ row.name }}<template v-if="row.me"> (siz)</template></span>
              <span class="ekip-iz"><span class="ekip-cubuk" :class="{ ben: row.me }" :style="{ width: `${(row.count / teamMax) * 100}%` }"></span></span>
              <span class="ekip-sayi">{{ row.count }}</span>
            </template>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.odak { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 24px 32px; }
.odak > * { max-width: 1120px; margin-inline: auto; }
.ust { display: flex; align-items: center; gap: 16px; margin-bottom: 16px; }
.saat { display: flex; align-items: baseline; gap: 8px; color: var(--c-mid); min-width: 0; }
.saat :deep(svg) { align-self: center; flex: none; }
.sn { font-size: 28px; font-weight: var(--bl-font-weight-semibold); color: var(--c-text); font-variant-numeric: tabular-nums; line-height: 1; }
.saat.doldu .sn { color: var(--c-soft); }
.saat-not { font-size: var(--bl-font-size-s); }
.ust-dugme { display: flex; gap: 8px; margin-left: auto; flex: none; }

.govde { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(240px, 1fr); gap: 16px; align-items: start; }
@media (max-width: 860px) { .govde { grid-template-columns: minmax(0, 1fr); } }

.kart { border: 1px solid var(--c-border); border-top: 3px solid var(--konu, var(--c-border)); border-radius: 0 0 12px 12px; background: var(--c-card); overflow: hidden; }
.kart-bas { display: flex; align-items: center; gap: 8px; padding: 10px 20px; background: var(--konu-bg); color: var(--konu); font-size: var(--bl-font-size-s); }
.kart-konu { font-weight: var(--bl-font-weight-semibold); }
.kart-sira { margin-left: auto; font-variant-numeric: tabular-nums; }
.kart-ic { padding: 24px 20px 20px; }
.kart-baslik { margin: 0 0 8px; font-size: 22px; line-height: 1.3; font-weight: var(--bl-font-weight-semibold); color: var(--c-text); overflow-wrap: anywhere; }
.kart-neden { margin: 0 0 24px; font-size: var(--bl-font-size-m); line-height: 1.6; color: var(--c-mid); overflow-wrap: anywhere; }
.kart-dugme { display: flex; flex-wrap: wrap; gap: 8px; }
.kart-alt { display: flex; align-items: baseline; gap: 12px; padding: 10px 20px; border-top: 1px solid var(--c-border); font-size: var(--bl-font-size-s); color: var(--c-mid); min-width: 0; }
.alt-etiket { flex: none; color: var(--c-faint); }
.alt-is { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.alt-is + .alt-is::before { content: "·"; margin-right: 12px; color: var(--c-faint); }
.kart.bos { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 20px; border-radius: 12px; border-top-width: 1px; color: var(--c-mid); }
.kart.bos p { margin: 0; }

.yan { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.kutu { border: 1px solid var(--c-border); border-radius: 12px; background: var(--c-card); padding: 16px; }
.halka-kutu { display: flex; align-items: center; gap: 16px; }
.halka { width: 80px; height: 80px; flex: none; }
.halka-iz { fill: none; stroke: var(--c-chip); stroke-width: 7; }
.halka-dolu { fill: none; stroke: var(--green); stroke-width: 7; stroke-linecap: round; transition: stroke-dasharray 0.3s ease; }
.halka-yazi { font-size: 17px; font-weight: var(--bl-font-weight-semibold); fill: var(--c-text); font-variant-numeric: tabular-nums; }
.kutu-baslik { margin: 0; font-size: var(--bl-font-size-m); font-weight: var(--bl-font-weight-semibold); color: var(--c-text); }
.kutu-not { margin: 2px 0 0; font-size: var(--bl-font-size-s); line-height: 1.5; color: var(--c-mid); }
.ekip-bas { margin: 0 0 12px; }
.ekip { display: grid; grid-template-columns: minmax(0, auto) minmax(40px, 1fr) auto; gap: 8px 12px; align-items: center; font-size: var(--bl-font-size-s); }
.ekip-ad { min-width: 0; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--c-mid); }
.ekip-ad.ben { color: var(--c-text); font-weight: var(--bl-font-weight-medium); }
.ekip-iz { height: 6px; border-radius: 3px; background: var(--c-chip); overflow: hidden; }
.ekip-cubuk { display: block; height: 100%; border-radius: 3px; background: color-mix(in srgb, var(--green) 55%, var(--c-chip)); }
.ekip-cubuk.ben { background: var(--green); }
.ekip-sayi { font-variant-numeric: tabular-nums; color: var(--c-text); }
@media (prefers-reduced-motion: reduce) { .halka-dolu { transition: none; } }
</style>
