<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { teamAccessIssue, teamClient, teamReachable, teamSession, teamUser, teamWorkspace } from "../teamConnection";
import {
  addTeamMember, generateTemporaryPassword, listMemberTasks, listTeamMembers, memberRoleHints, memberRoleLabels, removeTeamMember,
  setTeamMemberRole, setTeamMemberTasks, validateNewMember, type MemberTasks, type NewMember, type TeamMember,
} from "../teamMembers";
import { MAX_DAILY_TASKS, TASK_ROLES, taskRoleLabel, type TaskRole } from "../todayShare";
import type { WorkspaceRole } from "../salesWorkspaceAccess";
import ModalShell from "./ModalShell.vue";
import SeoCard from "./SeoCard.vue";

/** Oturumdaki kullanıcının bu çalışma alanındaki rolü. Yönetimi yalnızca `owner` görür. */
const props = defineProps<{ role: WorkspaceRole | null }>();
/** Kişi kendi yetkisini değiştirdiğinde Ekip sayfası çalışma alanı bilgisini yeniler. */
const emit = defineEmits<{ roleChanged: [] }>();

const roles: WorkspaceRole[] = ["owner", "editor", "viewer"];
const members = ref<TeamMember[]>([]);
const loading = ref(false);
const error = ref("");
const notice = ref("");
const busyMember = ref("");
// Reddedilen ya da vazgeçilen seçimde açılır liste kayıtlı role dönsün diye yeniden çizilir.
const listVersion = ref(0);
// Liste yüklendiyse kişinin güncel rolü oradan okunur; kendi yetkisini düşürdüğünde kontroller hemen kalkar.
const myRole = computed(() => members.value.find((member) => member.user_id === teamUser.value)?.role ?? props.role);
const isOwner = computed(() => myRole.value === "owner");
const online = computed(() => teamReachable.value !== false && !!teamSession.value);
const ownerCount = computed(() => members.value.filter((member) => member.role === "owner").length);
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

async function load() {
  if (!teamClient.value || !teamWorkspace.value || !teamSession.value || teamAccessIssue.value || !online.value) return;
  loading.value = true;
  error.value = "";
  try {
    const [list, shares] = await Promise.all([listTeamMembers(), listMemberTasks().catch(() => null)]);
    members.value = list;
    tasks.value = shares;
    listVersion.value++;
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Ekip üyeleri alınamadı.";
  } finally {
    loading.value = false;
  }
}
watch([teamClient, teamWorkspace, teamUser, online, () => props.role], () => {
  notice.value = "";
  if (!teamWorkspace.value) members.value = [];
  void load();
}, { immediate: true });

// ── Görev dağıtımı: rol ve günlük iş sayısı ────────────────────────────────
// Sunucu henüz güncellenmediyse `null` kalır ve sütunlar gösterilmez.
const tasks = ref<Map<string, MemberTasks> | null>(null);
const tasksOf = (member: TeamMember): MemberTasks => tasks.value?.get(member.user_id) ?? { role: "all", daily: 15 };
async function changeTasks(member: TeamMember, next: MemberTasks) {
  const now = tasksOf(member);
  if (busyMember.value || (next.role === now.role && next.daily === now.daily)) return;
  busyMember.value = member.user_id;
  error.value = "";
  notice.value = "";
  try {
    await setTeamMemberTasks(member.user_id, next);
    notice.value = `${member.display_name}: ${taskRoleLabel(next.role).toLocaleLowerCase("tr-TR")}, günde ${next.daily} iş. Yeni ayar bir sonraki pay alışta geçerli olur.`;
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Görev ayarı kaydedilemedi.";
  } finally {
    busyMember.value = "";
    await load();
  }
}
function changeDaily(member: TeamMember, value: unknown) {
  const daily = Math.round(Number(value));
  if (value === "" || !Number.isFinite(daily)) { listVersion.value++; return; }
  void changeTasks(member, { ...tasksOf(member), daily });
}

function lastOwner(member: TeamMember) {
  return member.role === "owner" && ownerCount.value <= 1;
}

const selfDemotion = ref<WorkspaceRole | null>(null);
function requestRole(member: TeamMember, role: WorkspaceRole) {
  if (!role || role === member.role || busyMember.value) return;
  if (member.user_id === teamUser.value && member.role === "owner") {
    selfDemotion.value = role;
    return;
  }
  void changeRole(member, role);
}
async function confirmSelfDemotion() {
  const role = selfDemotion.value;
  const self = members.value.find((member) => member.user_id === teamUser.value);
  selfDemotion.value = null;
  if (role && self) await changeRole(self, role);
}

async function changeRole(member: TeamMember, role: WorkspaceRole) {
  if (!role || role === member.role || busyMember.value) return;
  busyMember.value = member.user_id;
  error.value = "";
  notice.value = "";
  try {
    await setTeamMemberRole(member.user_id, role);
    notice.value = `${member.display_name} artık ${memberRoleLabels[role].toLocaleLowerCase("tr-TR")}.`;
    if (member.user_id === teamUser.value) emit("roleChanged");
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Yetki değiştirilemedi.";
  } finally {
    busyMember.value = "";
    await load();
  }
}

// ── Üyeyi çıkarma ──────────────────────────────────────────────────────────
const removing = ref<TeamMember | null>(null);
const removeBusy = ref(false);
async function confirmRemove() {
  const member = removing.value;
  if (!member) return;
  removeBusy.value = true;
  error.value = "";
  try {
    await removeTeamMember(member.user_id);
    notice.value = `${member.display_name} ekipten çıkarıldı.`;
    removing.value = null;
  } catch (problem) {
    error.value = problem instanceof Error ? problem.message : "Üye çıkarılamadı.";
    removing.value = null;
  } finally {
    removeBusy.value = false;
    await load();
  }
}

// ── Üye ekleme ─────────────────────────────────────────────────────────────
const adding = ref(false);
const addBusy = ref(false);
const addError = ref("");
const draft = ref<NewMember>({ email: "", display_name: "", password: "", role: "editor" });
const added = ref<{ name: string; email: string; password: string; created: boolean } | null>(null);
const copied = ref(false);

function openAdd() {
  draft.value = { email: "", display_name: "", password: generateTemporaryPassword(), role: "editor" };
  addError.value = "";
  added.value = null;
  copied.value = false;
  adding.value = true;
}
async function submitAdd() {
  if (addBusy.value) return;
  addError.value = validateNewMember(draft.value);
  if (addError.value) return;
  addBusy.value = true;
  try {
    const { created } = await addTeamMember(draft.value);
    added.value = { name: draft.value.display_name.trim(), email: draft.value.email.trim().toLowerCase(), password: draft.value.password, created };
    await load();
  } catch (problem) {
    addError.value = problem instanceof Error ? problem.message : "Üye eklenemedi.";
  } finally {
    addBusy.value = false;
  }
}
async function copyCredentials() {
  if (!added.value) return;
  await navigator.clipboard.writeText(`Inside Manager girişi\nE-posta: ${added.value.email}\nGeçici parola: ${added.value.password}\nİlk girişten sonra Sistem → Ekip ekranından parolanızı değiştirin.`);
  copied.value = true;
}
function closeAdd() {
  if (addBusy.value) return;
  adding.value = false;
  added.value = null;
  draft.value.password = "";
}
</script>

<template>
  <SeoCard icon="users" title="Ekip üyeleri" :sub="isOwner ? 'Üye ekleyin, yetkilerini düzenleyin veya ekipten çıkarın.' : 'Çalışma alanındaki kişiler ve yetkileri.'" stack>
    <bl-alert v-if="!online" variant="info" icon>Üye listesi için internet bağlantısı gerekiyor.</bl-alert>
    <bl-alert v-if="error" variant="danger" icon role="alert">{{ error }}</bl-alert>
    <bl-alert v-if="notice" variant="success" icon role="status">{{ notice }}</bl-alert>

    <bl-table v-if="members.length" class="dense members">
      <bl-table-header sticky>
        <bl-table-row>
          <bl-table-header-cell>Ad</bl-table-header-cell>
          <bl-table-header-cell v-if="isOwner">E-posta</bl-table-header-cell>
          <bl-table-header-cell>Yetki</bl-table-header-cell>
          <bl-table-header-cell v-if="tasks">Görev rolü</bl-table-header-cell>
          <bl-table-header-cell v-if="tasks">Günlük iş</bl-table-header-cell>
          <bl-table-header-cell v-if="isOwner">Son giriş</bl-table-header-cell>
          <bl-table-header-cell v-if="isOwner" />
        </bl-table-row>
      </bl-table-header>
      <bl-table-body>
        <bl-table-row v-for="member in members" :key="member.user_id">
          <bl-table-cell>
            <span class="member-name">{{ member.display_name }}</span>
            <bl-badge v-if="member.user_id === teamUser" size="small" class="tone-mid">Siz</bl-badge>
          </bl-table-cell>
          <bl-table-cell v-if="isOwner"><small>{{ member.email }}</small></bl-table-cell>
          <bl-table-cell>
            <bl-select v-if="isOwner" :key="`${member.user_id}:${listVersion}`" size="small" class="role-select" :value="member.role"
              :disabled="!online || !!busyMember || lastOwner(member)"
              :title="lastOwner(member) ? 'Çalışma alanında en az bir yönetici kalmalı' : undefined"
              @bl-select="requestRole(member, $event.detail?.value)">
              <bl-select-option v-for="role in roles" :key="role" :value="role">{{ memberRoleLabels[role] }}</bl-select-option>
            </bl-select>
            <template v-else>{{ memberRoleLabels[member.role] }}</template>
          </bl-table-cell>
          <bl-table-cell v-if="tasks">
            <bl-select v-if="isOwner" :key="`task:${member.user_id}:${listVersion}`" size="small" class="role-select" :value="tasksOf(member).role"
              :disabled="!online || !!busyMember" :aria-label="`${member.display_name} görev rolü`"
              @bl-select="changeTasks(member, { ...tasksOf(member), role: ($event.detail?.value ?? tasksOf(member).role) as TaskRole })">
              <bl-select-option v-for="option in TASK_ROLES" :key="option.key" :value="option.key" :title="option.hint">{{ option.label }}</bl-select-option>
            </bl-select>
            <template v-else>{{ taskRoleLabel(tasksOf(member).role) }}</template>
          </bl-table-cell>
          <bl-table-cell v-if="tasks">
            <bl-input v-if="isOwner" :key="`daily:${member.user_id}:${listVersion}`" size="small" class="daily-input" type="number" min="0" :max="MAX_DAILY_TASKS"
              :value="tasksOf(member).daily" :disabled="!online || !!busyMember" :aria-label="`${member.display_name} günlük iş sayısı`"
              @bl-change="changeDaily(member, $event.detail)" />
            <template v-else>{{ tasksOf(member).daily }}</template>
          </bl-table-cell>
          <bl-table-cell v-if="isOwner">
            <small>{{ member.last_sign_in_at ? dateFormat.format(new Date(member.last_sign_in_at)) : "Henüz giriş yok" }}</small>
          </bl-table-cell>
          <bl-table-cell v-if="isOwner" class="cell-end">
            <bl-button variant="tertiary" kind="danger" size="small" icon="delete" :label="`${member.display_name} üyesini çıkar`"
              :disabled="!online || !!busyMember || lastOwner(member)" @bl-click="removing = member" />
          </bl-table-cell>
        </bl-table-row>
      </bl-table-body>
    </bl-table>
    <p v-else-if="loading" class="members-note"><bl-spinner size="var(--bl-size-m)" /> Ekip üyeleri yükleniyor…</p>

    <template #actions>
      <bl-button variant="secondary" kind="neutral" icon="change" :disabled="!online || loading" @bl-click="load">Yenile</bl-button>
      <bl-button v-if="isOwner" icon="plus" :disabled="!online" @bl-click="openAdd">Üye ekle</bl-button>
    </template>
  </SeoCard>

  <Teleport to="body">
    <ModalShell :open="!!selfDemotion" label="Kendi yetkinizi değiştirin" title="Yönetici yetkinizi bırakıyorsunuz" @close="selfDemotion = null; load()">
      <p class="dialog-copy">
        Yetkiniz <strong>{{ selfDemotion ? memberRoleLabels[selfDemotion] : "" }}</strong> olacak. Bundan sonra üye ekleyemez,
        yetki değiştiremez ve ortak bağlantı ayarlarını yönetemezsiniz. Geri almak için başka bir yöneticiye başvurmanız gerekir.
      </p>
      <template #footer>
        <bl-button variant="secondary" kind="neutral" @bl-click="selfDemotion = null; load()">Vazgeç</bl-button>
        <bl-button kind="danger" @bl-click="confirmSelfDemotion">Yetkimi değiştir</bl-button>
      </template>
    </ModalShell>
    <ModalShell :open="!!removing" label="Üyeyi çıkar" title="Üyeyi ekipten çıkar" :closable="!removeBusy" @close="removing = null">
      <p class="dialog-copy">
        <strong>{{ removing?.display_name }}</strong> bu çalışma alanına erişemez. Hesabı silinmez; geçmiş mesajları ve
        oluşturduğu kayıtlar korunur. Daha sonra yeniden ekleyebilirsiniz.
      </p>
      <template #footer>
        <bl-button variant="secondary" kind="neutral" :disabled="removeBusy" @bl-click="removing = null">Vazgeç</bl-button>
        <bl-button kind="danger" :loading="removeBusy" @bl-click="confirmRemove">Ekipten çıkar</bl-button>
      </template>
    </ModalShell>

    <ModalShell :open="adding" label="Üye ekle" :title="added ? 'Üye eklendi' : 'Üye ekle'" :width="520" :closable="!addBusy" @close="closeAdd">
      <template v-if="added">
        <bl-alert variant="success" icon>
          <template v-if="added.created">{{ added.name }} için hesap açıldı ve ekibe eklendi.</template>
          <template v-else>{{ added.email }} adresiyle zaten bir hesap vardı. Parolası değişmedi, yalnızca ekibe eklendi.</template>
        </bl-alert>
        <dl v-if="added.created" class="credentials">
          <div><dt>E-posta</dt><dd>{{ added.email }}</dd></div>
          <div><dt>Geçici parola</dt><dd><code>{{ added.password }}</code></dd></div>
        </dl>
        <p v-if="added.created" class="dialog-copy">
          Bu bilgileri kişiye güvenli bir yoldan iletin. İlk girişte parolasını değiştirmesi istenir.
          Pencere kapandıktan sonra geçici parola yeniden gösterilmez.
        </p>
      </template>
      <form v-else class="add-form" @submit.prevent="submitAdd">
        <bl-input label="Ad soyad" required :value="draft.display_name" :disabled="addBusy" autofocus
          @bl-input="draft.display_name = $event.detail" />
        <bl-input label="E-posta" type="email" required :value="draft.email" :disabled="addBusy"
          @bl-input="draft.email = $event.detail" />
        <bl-select label="Yetki" :value="draft.role" :disabled="addBusy" :help-text="memberRoleHints[draft.role]"
          @bl-select="draft.role = $event.detail?.value ?? draft.role">
          <bl-select-option v-for="role in roles" :key="role" :value="role">{{ memberRoleLabels[role] }}</bl-select-option>
        </bl-select>
        <div class="password-row">
          <bl-input label="Geçici parola" required :value="draft.password" :disabled="addBusy" minlength="10" maxlength="72"
            help-text="En az 10 karakter. Kişi ilk girişte değiştirir." @bl-input="draft.password = $event.detail" />
          <bl-button variant="secondary" kind="neutral" icon="change" :disabled="addBusy" @bl-click="draft.password = generateTemporaryPassword()">Yeni üret</bl-button>
        </div>
        <p class="dialog-copy muted">Bu e-postayla zaten bir hesap varsa parolası değişmez; hesap yalnızca ekibe eklenir.</p>
        <bl-alert v-if="addError" variant="danger" icon role="alert">{{ addError }}</bl-alert>
        <button type="submit" hidden />
      </form>
      <template #footer>
        <template v-if="added">
          <bl-button v-if="added.created" variant="secondary" kind="neutral" icon="copy" @bl-click="copyCredentials">{{ copied ? "Kopyalandı" : "Giriş bilgilerini kopyala" }}</bl-button>
          <bl-button @bl-click="closeAdd">Tamam</bl-button>
        </template>
        <template v-else>
          <bl-button variant="secondary" kind="neutral" :disabled="addBusy" @bl-click="closeAdd">Vazgeç</bl-button>
          <bl-button :loading="addBusy" @bl-click="submitAdd">Hesabı aç ve ekle</bl-button>
        </template>
      </template>
    </ModalShell>
  </Teleport>
</template>

<style scoped>
.members { width: 100%; }
.member-name { margin-right: var(--bl-size-2xs); font-weight: var(--bl-font-weight-medium); }
.role-select { width: 150px; }
.daily-input { width: 84px; }
.members-note { display: flex; align-items: center; gap: var(--bl-size-xs); margin: 0; color: var(--c-mid); font-size: var(--bl-font-size-s); }
.dialog-copy { margin: 0; color: var(--c-text); font-size: var(--bl-font-size-m); line-height: 1.5; }
.dialog-copy.muted { color: var(--c-mid); font-size: var(--bl-font-size-s); }
.add-form { display: grid; gap: var(--bl-size-s); }
.password-row { display: flex; align-items: flex-start; gap: var(--bl-size-xs); }
.password-row bl-input { flex: 1; }
.password-row bl-button { flex: none; }
.credentials { display: grid; gap: var(--bl-size-2xs); margin: var(--bl-size-s) 0; }
.credentials > div { display: grid; grid-template-columns: 120px 1fr; gap: var(--bl-size-xs); }
.credentials dt { color: var(--c-mid); font-size: var(--bl-font-size-s); }
.credentials dd { margin: 0; font-weight: var(--bl-font-weight-semibold); overflow-wrap: anywhere; }
.credentials code { font-size: var(--bl-font-size-m); user-select: all; }
</style>
