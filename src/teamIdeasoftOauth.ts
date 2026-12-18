import { teamAccessIssue, teamClient, teamReachable, teamSession, teamUser, teamWorkspace } from "./teamConnection";

/** `team-ideasoft-oauth` işlevinin döndürdüğü, gizli değer içermeyen bağlantı durumu. */
export type IdeasoftOauthStatus = {
  connected: boolean;
  needs_reauth?: boolean;
  pending: boolean;
  pending_error?: string | null;
  origin?: string | null;
  connected_at?: string | null;
  access_expires_at?: string | null;
  /** IdeaSoft panelindeki API kaydına yazılacak Redirect URL. */
  redirect_uri: string;
  /** Sunucuda bu çalışma alanı için mağaza adresi tanımlı mı. */
  store_configured: boolean;
};

const messages: Record<string, string> = {
  sign_in_required: "Ekip oturumu doğrulanamadı. Oturumunuzu kontrol edin.",
  integration_access_denied: "IdeaSoft bağlantısını yalnızca yönetici ve düzenleyici üyeler görebilir.",
  ideasoft_oauth_owner_required: "IdeaSoft bağlantısını yalnızca yönetici kurabilir.",
  ideasoft_store_not_configured: "Sunucuda bu çalışma alanı için mağaza adresi tanımlı değil (Supabase Secrets).",
  ideasoft_oauth_unavailable: "Otomatik yenileme Supabase’te henüz kurulmadı ya da şu anda ulaşılamıyor.",
  invalid_request: "Client ID ve Client Secret değerlerini kontrol edin.",
};

export const pendingErrorMessages: Record<string, string> = {
  access_denied: "IdeaSoft panelinde izin verilmedi.",
  invalid_client: "Client ID ya da Client Secret hatalı.",
  redirect_uri_mismatch: "Paneldeki Redirect URL, yukarıdaki adresle aynı değil.",
  invalid_grant: "Yetki kodunun süresi doldu. Yeniden deneyin.",
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const client = teamClient.value;
  const workspace = teamWorkspace.value;
  const user = teamUser.value;
  if (!client || !workspace || !teamSession.value || teamAccessIssue.value) throw new Error("Önce ekip çalışma alanını açın.");
  if (teamReachable.value === false || !navigator.onLine) throw new Error("IdeaSoft bağlantısı için internet ve Supabase bağlantısı gerekiyor.");
  const result = await client.functions.invoke<T>("team-ideasoft-oauth", { body: { workspace, ...body } });
  if (client !== teamClient.value || workspace !== teamWorkspace.value || user !== teamUser.value) {
    throw new Error("Çalışma alanı veya oturum değişti.");
  }
  if (result.error) {
    const response = result.error.context;
    if (response instanceof Response) {
      if (response.status === 404) throw new Error("Otomatik yenileme işlevi bu Supabase projesinde henüz yayımlanmadı.");
      const info = await response.json().catch(() => null);
      if (typeof info?.error === "string" && Object.prototype.hasOwnProperty.call(messages, info.error)) throw new Error(messages[info.error]);
    }
    throw new Error("IdeaSoft bağlantı servisine ulaşılamadı. Yeniden deneyin.");
  }
  if (!result.data) throw new Error("IdeaSoft bağlantı servisi beklenmeyen bir yanıt verdi.");
  return result.data;
}

export function ideasoftOauthStatus(): Promise<IdeasoftOauthStatus> {
  return call<IdeasoftOauthStatus>({ operation: "status" });
}

/** Yetkilendirmeyi başlatır; dönen adres sistem tarayıcısında açılır. Gizli anahtar yerelde saklanmaz. */
export async function beginIdeasoftOauth(clientId: string, clientSecret: string): Promise<string> {
  const id = clientId.trim(), secret = clientSecret.trim();
  if (!/^[!-~]{1,200}$/.test(id)) throw new Error("Client ID değerini panelden kopyalayıp yapıştırın.");
  if (!/^[!-~]{1,400}$/.test(secret)) throw new Error("Client Secret değerini panelden kopyalayıp yapıştırın.");
  const { authorize_url } = await call<{ authorize_url: string }>({ operation: "begin", client_id: id, client_secret: secret });
  const url = new URL(authorize_url);
  if (url.protocol !== "https:" || url.pathname !== "/panel/auth") throw new Error("IdeaSoft yetki adresi doğrulanamadı.");
  return url.toString();
}
