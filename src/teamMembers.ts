import { computed } from "vue";
import { teamAccessIssue, teamClient, teamReachable, teamSession, teamUser, teamWorkspace } from "./teamConnection";
import type { WorkspaceRole } from "./salesWorkspaceAccess";

export type TeamMember = {
  user_id: string;
  display_name: string;
  email: string | null;
  role: WorkspaceRole;
  last_sign_in_at: string | null;
};
export type NewMember = { email: string; display_name: string; password: string; role: WorkspaceRole };

export const memberRoleLabels: Record<WorkspaceRole, string> = {
  owner: "Yönetici",
  editor: "Düzenleyici",
  viewer: "Görüntüleyici",
};
export const memberRoleHints: Record<WorkspaceRole, string> = {
  owner: "Tüm kayıtları düzenler, ekip üyelerini ve ortak bağlantıları yönetir.",
  editor: "Kişi, teklif, ürün ve içerik kayıtlarını düzenler.",
  viewer: "Kayıtları görür, değiştiremez.",
};

/** Yönetici tarafından geçici parolayla açılan hesap, ilk girişte parolasını değiştirir. */
export const mustChangePassword = computed(() => teamSession.value?.user.user_metadata?.must_change_password === true);

type RpcError = { code?: string; message?: string } | null;

function scope() {
  const client = teamClient.value;
  const workspace = teamWorkspace.value;
  const user = teamUser.value;
  if (!client || !workspace || !user || !teamSession.value || teamAccessIssue.value) throw new Error("Önce ekip çalışma alanını açın.");
  if (teamReachable.value === false || !navigator.onLine) throw new Error("Ekip üyelerini yönetmek için internet bağlantısı gerekiyor.");
  const current = () => client === teamClient.value && workspace === teamWorkspace.value && user === teamUser.value
    && !!teamSession.value && !teamAccessIssue.value;
  return { client, workspace, current };
}

function memberError(error: RpcError): Error {
  if (error?.code === "PGRST202") return new Error("Ekip yönetimi bu Supabase projesinde henüz kurulmadı.");
  if (error?.code === "42501") return new Error("Bu işlem için yönetici yetkisi gerekiyor.");
  if (error?.code === "23514") return new Error("Çalışma alanında en az bir yönetici kalmalı.");
  if (error?.code === "P0002") return new Error("Üye bulunamadı. Listeyi yenileyin.");
  return new Error("İşlem tamamlanamadı. Bağlantıyı kontrol edip tekrar deneyin.");
}

export async function listTeamMembers(): Promise<TeamMember[]> {
  const { client, workspace, current } = scope();
  const { data, error } = await client.rpc("team_workspace_members", { target_workspace: workspace }).retry(false);
  if (!current()) throw new Error("Çalışma alanı veya oturum değişti.");
  if (error) throw memberError(error);
  return (data ?? []) as TeamMember[];
}

export async function setTeamMemberRole(userId: string, role: WorkspaceRole): Promise<void> {
  const { client, workspace } = scope();
  const { error } = await client.rpc("team_set_member_role", { target_workspace: workspace, target_user: userId, next_role: role }).retry(false);
  if (error) throw memberError(error);
}

export async function removeTeamMember(userId: string): Promise<void> {
  const { client, workspace } = scope();
  const { error } = await client.rpc("team_remove_member", { target_workspace: workspace, target_user: userId }).retry(false);
  if (error) throw memberError(error);
}

export function validateNewMember(input: NewMember): string {
  if (!input.display_name.trim()) return "Ad soyad girin.";
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(input.email.trim())) return "Geçerli bir e-posta adresi girin.";
  if (input.password.length < 10) return "Geçici parola en az 10 karakter olmalı.";
  if (input.password.length > 72) return "Geçici parola en fazla 72 karakter olabilir.";
  return "";
}

/** Hesabı yoksa geçici parolayla açar; varsa parolasına dokunmadan ekibe ekler. */
export async function addTeamMember(input: NewMember): Promise<{ created: boolean }> {
  const problem = validateNewMember(input);
  if (problem) throw new Error(problem);
  const { client, workspace, current } = scope();
  const result = await client.functions.invoke<{ created: boolean }>("team-members", {
    body: { workspace, email: input.email.trim(), display_name: input.display_name.trim(), password: input.password, role: input.role },
  });
  if (!current()) throw new Error("Çalışma alanı veya oturum değişti.");
  if (result.error) {
    const response = result.error.context;
    if (response instanceof Response) {
      if (response.status === 404) throw new Error("Üye ekleme işlevi bu Supabase projesinde henüz yayımlanmadı.");
      const info = await response.json().catch(() => null);
      if (info?.error === "member_admin_owner_required") throw new Error("Üye eklemek için yönetici yetkisi gerekiyor.");
      if (info?.error === "already_member") throw new Error("Bu e-posta adresiyle bir üye zaten ekipte.");
      if (info?.error === "weak_password") throw new Error("Supabase bu parolayı zayıf buldu. Daha uzun ya da karmaşık bir parola deneyin.");
      if (info?.error === "sign_in_required") throw new Error("Oturumunuz doğrulanamadı. Yeniden giriş yapın.");
      if (info?.error === "invalid_request") throw new Error("Bilgiler geçersiz. Alanları kontrol edin.");
    }
    throw new Error("Üye eklenemedi. Bağlantıyı kontrol edip tekrar deneyin.");
  }
  return { created: result.data?.created === true };
}

/** Okunması kolay, karışmayan karakterlerle geçici parola. */
export function generateTemporaryPassword(length = 14): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export async function changeTeamPassword(currentPassword: string, nextPassword: string): Promise<void> {
  const client = teamClient.value;
  if (!client || !teamSession.value) throw new Error("Önce ekip hesabıyla giriş yapın.");
  if (teamReachable.value === false || !navigator.onLine) throw new Error("Parolayı değiştirmek için internet bağlantısı gerekiyor.");
  if (!currentPassword) throw new Error("Mevcut parolanızı girin.");
  if (nextPassword.length < 10) throw new Error("Yeni parola en az 10 karakter olmalı.");
  if (nextPassword.length > 72) throw new Error("Yeni parola en fazla 72 karakter olabilir.");
  if (nextPassword === currentPassword) throw new Error("Yeni parola mevcut paroladan farklı olmalı.");
  const { error } = await client.auth.updateUser({
    password: nextPassword, current_password: currentPassword, data: { must_change_password: false },
  });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === "same_password") throw new Error("Yeni parola mevcut paroladan farklı olmalı.");
  if (code === "weak_password") throw new Error("Supabase bu parolayı zayıf buldu. Daha uzun ya da karmaşık bir parola deneyin.");
  if (code === "invalid_credentials" || code === "current_password_mismatch") throw new Error("Mevcut parola doğru değil.");
  if (code === "reauthentication_needed") throw new Error("Supabase parola değişikliği için ek doğrulama istiyor. Yöneticinize başvurun.");
  throw new Error("Parola değiştirilemedi. Bağlantıyı kontrol edip tekrar deneyin.");
}
