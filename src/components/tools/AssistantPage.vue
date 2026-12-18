<script setup lang="ts">
/**
 * Yapay Zekâ Asistanı — analiz verisini konuşarak sorgulama.
 *
 * ⚠️ **Asistan hiçbir şey YAZMAZ.** Canonical, meta, IdeaSoft gönderimi — hepsi kendi açık
 * onaylı akışlarında kalıyor. Kullanıcının "toplu değil, tek tek, onayla" kuralı bir sohbet
 * arayüzüyle delinmez. Asistan okur, yorumlar, önceliklendirir; uygular kullanıcı.
 *
 * ⚠️ Bağlamı kullanıcı **girişin solundaki "+" menüsünden** seçiyor (Faz A). Önceden
 * bulunulan ekrana kilitliydi ve şerit bunu itiraf ediyordu: *"başka bir aracın verisini
 * sormak için önce o ekrana gidin"*. Seçili kaynaklar çip olarak görünür — kullanıcı
 * asistanın neyi "gördüğünü" bilmeden sorduğu soruya güvenemez.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useStore } from "../../store";
import { NAV } from "../../navigation";
import { SOURCES, TOTAL_LINE_BUDGET, linesPerSource, sourceByKey } from "../../assistantSources";
import Icon from "../Icon.vue";
import ModalShell from "../ModalShell.vue";
import MarkdownText from "../MarkdownText.vue";

const store = useStore();
const draft = ref("");
const scroller = ref<HTMLElement | null>(null);

// --- Geçmiş sohbetler ---
const histOpen = ref(false);
/** Silme onayı bekleyen sohbet; `confirmAll` ise tüm geçmiş. */
const pendingDelete = ref<number | null>(null);
const confirmAll = ref(false);

const deletingTitle = computed(
  () => store.chatSessions.find((s) => s.id === pendingDelete.value)?.title ?? "",
);

/** Geçmiş satırındaki kaynak etiketi. `tool_page` artık virgüllü liste olabiliyor. */
function toolLabel(key: string): string {
  return key
    .split(",")
    .map((k) => sourceByKey(k.trim())?.label ?? NAV.find((n) => n.key === k.trim())?.label ?? "")
    .filter(Boolean)
    .join(", ");
}
const fmtDate = (s: string) => s.replace("T", " ").slice(0, 16);

// --- Bağlam kaynakları ("+" menüsü) ---
const menuOpen = ref(false);
const menuWrap = ref<HTMLElement | null>(null);

/** Menüde gösterilen liste: her kaynağın etiketi, satır sayısı ve seçilebilirliği. */
const menuItems = computed(() =>
  SOURCES.map((s) => ({
    key: s.key,
    label: s.label,
    hint: s.hint,
    total: s.total(store.sourceData()),
    ready: s.available(store.sourceData()),
    on: store.assistantSources.includes(s.key),
  })),
);
/** Seçili VE verisi olan kaynaklar — çipler ve bütçe bunu sayıyor. */
const chosen = computed(() => store.activeSources());
/** Kaynak başına düşen satır — kullanıcı bütçenin paylaştığını görebilmeli. */
const perSource = computed(() => linesPerSource(chosen.value.length));

// Dışarı tıklayınca kapansın; menü küçük bir popover, modal değil.
function onDocClick(e: MouseEvent) {
  if (menuWrap.value && !menuWrap.value.contains(e.target as Node)) menuOpen.value = false;
}
onMounted(() => document.addEventListener("click", onDocClick));
onUnmounted(() => document.removeEventListener("click", onDocClick));

async function openSession(id: number) {
  await store.openChatSession(id);
  histOpen.value = false;
  await nextTick();
  scrollDown();
}

function askDelete(id: number) {
  pendingDelete.value = id;
}
function cancelDelete() {
  pendingDelete.value = null;
  confirmAll.value = false;
}
async function doDelete() {
  if (confirmAll.value) await store.deleteAllChatSessions();
  else if (pendingDelete.value !== null) await store.deleteChatSession(pendingDelete.value);
  cancelDelete();
  if (!store.chatSessions.length) histOpen.value = false;
}

const hasReport = computed(() => !!store.opportunity);

/**
 * ⚠️ Önbelleği bu ekran da yüklemeli. Aksi halde uygulamayı açıp doğrudan asistana geçen
 * kullanıcı "veri yok" görüyor — oysa analiz veritabanında duruyor. (Doğrulama sırasında
 * yakalandı: araç ekranlarına uğramadan gelince asistan boş kalıyordu.)
 */
onMounted(async () => {
  if (!store.opportunity) await store.loadOpportunityCache();
  // Sonuçlar ve Katalog kaynakları da menüde seçilebilir olmalı; verileri burada hazırlanıyor.
  if (!store.outcomeSummary) void store.loadOutcomes();
  if (!store.allRows.length) void store.reload();
  // Geçmiş her açılışta tazelenir — uygulama yeniden başlatıldığında sohbetler burada olmalı.
  void store.loadChatSessions();
  // Varsayılan seçim: geldiğiniz araç ekranı. Rapor yüklendikten SONRA hesaplanıyor,
  // yoksa `available()` her kaynak için false döner ve seçim boş kalırdı.
  if (!store.assistantSources.length) store.assistantSources = store.defaultSources();
});

const SUGGESTIONS = [
  "Bu listede en çok tıklama kaçıran 5 sayfa hangileri ve neden?",
  "Hangi kategoriye odaklanırsam en çok kazancım olur?",
  "Bu verideki en acil üç işi sırala.",
  "Bir sayfanın konumu iyi ama tıklaması düşükse ne yapmalıyım?",
];

async function send(text?: string) {
  const q = text ?? draft.value;
  if (!q.trim() || store.chatBusy) return;
  draft.value = "";
  const p = store.askAssistant(q);
  await nextTick();
  scrollDown();
  await p;
  await nextTick();
  scrollDown();
}

function scrollDown() {
  const el = scroller.value;
  if (el) el.scrollTop = el.scrollHeight;
}

// Akış sürerken de alta yapış: cevap büyüdükçe kullanıcı elle kaydırmasın.
watch(
  // `at(-1)` değil: tsconfig hedefi ES2022'nin altında.
  () => store.chat[store.chat.length - 1]?.text,
  async () => {
    await nextTick();
    scrollDown();
  },
);
</script>

<template>
  <div class="page">
    <div class="ctx">
      <Icon name="info" :size="12" />
      <span v-if="!hasReport">
        Henüz analiz çalıştırılmadı — asistanın elinde veri yok.
        <a class="link" @click="store.page = 'overview'">Genel Bakış</a>'tan çalıştırın.
      </span>
      <span v-else-if="chosen.length">
        <b>{{ chosen.length }} veri kaynağı</b> yüklü · kaynak başına {{ perSource }} satır
        (toplam bütçe {{ TOTAL_LINE_BUDGET }})
      </span>
      <span v-else>
        Hiçbir kaynak seçili değil — asistan yalnızca genel özeti görüyor. Girişteki
        <b>+</b> ile ekleyin.
      </span>
      <div style="flex: 1"></div>
      <span v-if="store.chatModel" class="model-tag">{{ store.chatModel }}</span>
      <a
        v-if="store.chatSessions.length"
        class="link"
        @click="histOpen = !histOpen"
      >
        geçmiş sohbetler ({{ store.chatSessions.length }})
      </a>
      <bl-button v-if="store.chat.length" variant="secondary" kind="neutral" size="small" :disabled="store.chatBusy" @bl-click="store.newChat()">Yeni sohbet</bl-button>
    </div>

    <!-- Geçmiş listesi: kart geçmişindeki `hist-line` deseninin aynısı — açılır, yer kaplamaz. -->
    <div v-if="histOpen && store.chatSessions.length" class="hist">
      <div
        v-for="s in store.chatSessions"
        :key="s.id"
        class="h-row"
        :class="{ on: store.chatId === s.id }"
        @click="openSession(s.id)"
      >
        <div class="h-main">
          <div class="h-title">{{ s.title }}</div>
          <div class="h-meta">
            {{ fmtDate(s.updated_at) }} · {{ s.messages }} mesaj
            <template v-if="toolLabel(s.tool_page)"> · {{ toolLabel(s.tool_page) }}</template>
            <template v-if="s.model"> · {{ s.model }}</template>
          </div>
        </div>
        <!-- Silme kullanıcı insiyatifinde; satırı açmasın diye tıklama durduruluyor. -->
        <span class="h-del" @click.stop>
          <bl-button variant="tertiary" kind="neutral" size="small" icon="close" title="Bu sohbeti sil" label="Bu sohbeti sil" @bl-click="askDelete(s.id)" />
        </span>
      </div>
      <div class="h-foot">
        <a class="link danger" @click="confirmAll = true">Tüm geçmişi sil</a>
      </div>
    </div>

    <!-- Silme onayı: geçmiş geri getirilemez, sessizce silinmemeli. -->
    <ModalShell
      :open="pendingDelete !== null || confirmAll"
      label="Sohbet silme onayı"
      icon="alert"
      :title="confirmAll ? 'Tüm sohbet geçmişi silinecek' : 'Bu sohbet silinecek'"
      :sub="confirmAll ? `${store.chatSessions.length} sohbet` : deletingTitle"
      :width="420"
      @close="cancelDelete()"
    >
      <div class="warn">
        <Icon name="info" :size="13" />
        <span>Silinen sohbet geri getirilemez. Analiz verileriniz etkilenmez.</span>
      </div>
      <template #footer>
        <bl-button variant="secondary" kind="neutral" @bl-click="cancelDelete()">Vazgeç</bl-button>
        <div style="flex: 1"></div>
        <bl-button kind="danger" icon="close" @bl-click="doDelete()">Sil</bl-button>
      </template>
    </ModalShell>

    <div ref="scroller" class="thread om-scroll">
      <!-- Boş durum: asistanın ne işe yaradığını anlatmanın en kısa yolu örnek sorular. -->
      <div v-if="!store.chat.length" class="intro">
        <div class="icon-badge"><Icon name="message" :size="15" /></div>
        <p class="i-title">Verinizi konuşarak sorgulayın</p>
        <p class="i-sub">
          Asistan yalnızca ekrandaki Search Console verisine bakar; veride olmayan bir şey
          sorulursa bilmediğini söyler. Hiçbir değişiklik yapmaz — öneri verir, uygulamak size
          kalır.
        </p>
        <div class="sugg">
          <bl-button v-for="s in SUGGESTIONS" :key="s" class="s-item" variant="secondary" kind="neutral" :disabled="!hasReport || store.chatBusy" @bl-click="send(s)">{{ s }}</bl-button>
        </div>
      </div>

      <!-- ⚠️ `:class="m.role"` KULLANMA: `role` değeri "model" ve bu, üstteki model
           rozetinin `.model` kuralına takılıyordu (koyu temada satır tamamen çip
           arka planına bürünüyordu). Sınıf adı veriden türetilmemeli. -->
      <div v-for="(m, i) in store.chat" :key="i" class="msg" :class="`from-${m.role}`">
        <div class="bubble">
          <MarkdownText v-if="m.text" :text="m.text" />
          <!-- Düşünce parçaları filtrelendiği için ilk saniyelerde balon boş kalır;
               burada kör bir döner ikon değil, modelin GERÇEKTEN çalıştığı sinyali var. -->
          <div v-else-if="store.chatThinking" class="think">
            <span class="d"></span><span class="d"></span><span class="d"></span>
            düşünüyor…
          </div>
        </div>
      </div>
    </div>

    <!-- ⚠️ Çipler ve giriş TEK kapta: "+" menüsü bu kaba göre konumlanıyor, düğmeye göre
         değil. Düğmeye çapalanınca menü kontrol ettiği çiplerin üstünü örtüyordu; çipler
         iki satıra sardığında sabit bir kaydırma da yetmezdi. -->
    <div class="dock">
    <!-- Seçili kaynaklar: asistanın neyi gördüğü girişin hemen üstünde, gözden kaçmasın. -->
    <div v-if="chosen.length" class="src-chips">
      <bl-tag v-for="s in chosen" :key="s.key" size="small" variant="removable" :value="s.key" :title="`${s.label} — bağlamdan çıkar`" @bl-tag-click="store.toggleSource(s.key)">{{ s.label }}</bl-tag>
    </div>

    <div class="composer">
      <!-- "+" — hangi ekranların verisiyle konuşulacağı buradan seçiliyor (Faz A). -->
      <div ref="menuWrap" class="src-wrap">
        <bl-button variant="secondary" kind="neutral" icon="plus" :class="{ on: menuOpen }" :disabled="!hasReport" title="Veri kaynağı ekle" @bl-click="menuOpen = !menuOpen"></bl-button>
        <div v-if="menuOpen" class="menu">
          <div class="m-head">Hangi verilerle konuşulsun?</div>
          <button
            v-for="m in menuItems"
            :key="m.key"
            class="m-row"
            :class="{ on: m.on }"
            :disabled="!m.ready"
            :data-tip="m.ready ? m.hint : 'Bu ekranın verisi henüz yok'"
            @click="store.toggleSource(m.key)"
          >
            <span class="m-box"><Icon v-if="m.on" name="check" :size="11" :stroke-width="3" /></span>
            <span class="m-label">{{ m.label }}</span>
            <span v-if="m.ready" class="chip-count">{{ m.total }}</span>
          </button>
          <div class="m-foot">
            Seçili kaynak başına {{ perSource }} satır gönderilir; toplam bütçe
            {{ TOTAL_LINE_BUDGET }} satır.
          </div>
        </div>
      </div>
      <textarea
        v-model="draft"
        class="input"
        rows="1"
        placeholder="Veriye dair bir şey sorun… (⌘↵ ile gönder)"
        :disabled="!hasReport"
        @keydown.enter.exact.prevent="send()"
        @keydown.meta.enter.prevent="send()"
        @keydown.ctrl.enter.prevent="send()"
      ></textarea>
      <bl-button icon="ai" :disabled="!draft.trim() || store.chatBusy || !hasReport" @bl-click="send()" :loading="store.chatBusy">{{ store.chatBusy ? "Yanıtlanıyor…" : "Sor" }}</bl-button>
    </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 16px 24px 20px;
}
.ctx {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-list);
  border: 1px solid var(--c-border-soft);
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.model-tag {
  padding: 2px 8px;
  border-radius: var(--bl-border-radius-pill);
  background: var(--c-chip);
  color: var(--c-soft);
  font-size: var(--bl-font-size-xs);
  font-weight: var(--bl-font-weight-semibold);
}

/* Geçmiş sohbet listesi */
.hist {
  flex: none;
  margin-bottom: 12px;
  max-height: 240px;
  overflow-y: auto;
  border: 1px solid var(--c-border-soft);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
}
.h-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--c-border-soft);
  cursor: pointer;
}
.h-row:last-of-type {
  border-bottom: 0;
}
.h-row:hover {
  background: var(--c-hover);
}
/* Açık olan sohbet: hangi konuşmanın ekranda olduğu listeden de görünsün. */
.h-row.on {
  background: var(--accent-tint);
}
.h-main {
  flex: 1;
  min-width: 0;
}
.h-title {
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-medium);
  color: var(--c-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.h-meta {
  margin-top: 2px;
  font-size: var(--bl-font-size-xs);
  color: var(--c-faint);
}
.h-del { flex: none; }
.h-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--c-border-soft);
  font-size: var(--bl-font-size-s);
}
.link.danger {
  color: var(--badge-eksik-c);
}

.thread {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}
.intro {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 40px 20px 20px;
}
.i-title {
  margin: 12px 0 0;
  font-size: var(--bl-font-size-l);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-text);
}
.i-sub {
  margin: 8px 0 0;
  max-width: 480px;
  font-size: var(--bl-font-size-s);
  line-height: 1.6;
  color: var(--c-soft);
}
.sugg {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
  width: 100%;
  max-width: 480px;
}
.s-item { --bl-button-display: block; --bl-button-justify: flex-start; }

.msg {
  display: flex;
  margin-bottom: 12px;
}
.msg.from-user {
  justify-content: flex-end;
}
.bubble {
  max-width: 78%;
  padding: 12px 12px;
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  border: 1px solid var(--c-border-soft);
  color: var(--c-text);
}
.msg.from-user .bubble {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bl-color-neutral-full);
}
/* Kullanıcı balonunda kod parçası accent üzerinde okunmalı. */
.msg.from-user .bubble :deep(code) {
  background: color-mix(in srgb, var(--bl-color-neutral-full) 22%, transparent);
  color: var(--bl-color-neutral-full);
}
.think {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--bl-font-size-s);
  color: var(--c-soft);
}
.think .d {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--c-soft);
  animation: think 1.1s ease-in-out infinite;
}
.think .d:nth-child(2) {
  animation-delay: 0.16s;
}
.think .d:nth-child(3) {
  animation-delay: 0.32s;
  margin-right: 4px;
}
@keyframes think {
  0%, 60%, 100% { opacity: 0.3; }
  30% { opacity: 1; }
}

/* ---- bağlam kaynakları ---- */
/* ⚠️ `.chip` / `.chip-count` global (styles.css) — SeoTable'ın filtre çipleriyle aynı
   geometri. Buraya kopyalanmasın; iki tanım zamanla ayrışır. */
/* Çipler + giriş tek kap. Menü buna çapalanıyor (bkz. `.menu`). */
.dock {
  flex: none;
  position: relative;
  margin-top: 12px;
}
.src-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  margin-top: 8px;
}
/* ⚠️ `position: static` BİLİNÇLİ: menü `.dock`a çapalansın diye. Buraya `relative`
   koyulursa menü yeniden çiplerin üstünü örter. */
.src-wrap {
  flex: none;
}
.plus {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-input);
  color: var(--c-mid);
  cursor: pointer;
  transition: background 0.18s cubic-bezier(0.32, 0.72, 0, 1),
    border-color 0.18s cubic-bezier(0.32, 0.72, 0, 1);
}
.plus:hover:not(:disabled) {
  background: var(--c-hover);
}
.plus.on {
  border-color: var(--accent);
  color: var(--accent);
}
.plus:disabled {
  opacity: 0.5;
  cursor: default;
}
/* Menü yukarı açılıyor: giriş kutusu ekranın altında, aşağı açılsa kırpılırdı.
   `.dock`un TAMAMININ üstünde duruyor — çipler iki satıra sarsa bile örtmüyor. */
.menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 30;
  width: 268px;
  padding: 8px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-card);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.13);
}
.m-head {
  padding: 8px 8px 8px;
  font-size: var(--bl-font-size-s);
  font-weight: var(--bl-font-weight-semibold);
  color: var(--c-faint);
}
.m-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 8px;
  border: none;
  border-radius: var(--bl-border-radius-l);
  background: transparent;
  color: var(--c-text);
  font-size: var(--bl-font-size-s);
  font-family: inherit;
  cursor: pointer;
  text-align: left;
}
.m-row:hover:not(:disabled) {
  background: var(--c-hover);
}
.m-row:disabled {
  opacity: 0.42;
  cursor: default;
}
.m-box {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: 1.5px solid var(--c-border);
  border-radius: var(--bl-border-radius-m);
  color: var(--bl-color-neutral-full);
}
.m-row.on .m-box {
  background: var(--accent);
  border-color: var(--accent);
}
.m-label {
  flex: 1;
  min-width: 0;
}
.m-foot {
  padding: 8px 8px 4px;
  margin-top: 4px;
  border-top: 1px solid var(--c-border-soft);
  font-size: var(--bl-font-size-xs);
  line-height: 1.5;
  color: var(--c-faint);
}
.input {
  flex: 1;
  min-height: 40px;
  max-height: 140px;
  padding: 12px 12px;
  border: 1px solid var(--c-border);
  border-radius: var(--bl-border-radius-l);
  background: var(--c-input);
  color: var(--c-text);
  font-size: var(--bl-font-size-s);
  font-family: inherit;
  line-height: 1.5;
  resize: vertical;
}
.input:focus {
  outline: none;
  border-color: var(--accent);
}
.input:disabled {
  opacity: 0.55;
}
.link {
  color: var(--accent);
  cursor: pointer;
  font-weight: var(--bl-font-weight-medium);
}
</style>
