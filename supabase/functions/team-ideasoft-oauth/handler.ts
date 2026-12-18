// IdeaSoft OAuth bağlantısı (authorization code).
//
// POST (uygulamadan, ekip oturumuyla):
//   begin  – yönetici Client ID / Client Secret verir; işlev tek kullanımlık state üretir ve
//            IdeaSoft yetki sayfasının adresini döndürür.
//   status – bağlantının durumu ve panelde tanımlanacak Redirect URL.
// GET (IdeaSoft'tan tarayıcı yönlendirmesi): yetki kodu yalnızca 30 saniye geçerli olduğu için
//   kod burada hemen token'a çevrilir ve Vault'a yazılır. Bu yüzden işlev geçit JWT denetimi
//   KAPALI yayımlanır; POST istekleri oturumu ve rolü kendisi doğrular, GET yalnızca daha önce
//   bir yöneticinin başlattığı state ile çalışır.
const workspaceId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const credential = /^[!-~]+$/;
const tokenValue = /^[A-Za-z0-9._~+/-]+=*$/;
const functionPath = "/functions/v1/team-ideasoft-oauth";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

type Env = (name: string) => string | undefined;
type Row = Record<string, unknown>;
export type Tokens = { access_token: string; refresh_token: string; expires_in: number };

const object = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const signal = (ms = 8_000) => AbortSignal.timeout(ms);

// Supabase, işlev alan adından dönen HTML'i düz metne çevirir; bu yüzden sonuç düz metindir.
function page(message: string, status = 200) {
  return new Response(`Inside Manager\n\n${message}\n`, {
    status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function projectKey(env: Env, kind: "publishable" | "secret"): string | undefined {
  try {
    const keys = JSON.parse(env(`SUPABASE_${kind.toUpperCase()}_KEYS`) ?? "{}");
    if (typeof keys?.default === "string" && keys.default.startsWith(`sb_${kind}_`)) return keys.default;
  } catch { /* Older projects expose legacy keys separately. */ }
  return env(kind === "secret" ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_ANON_KEY");
}

function storeOrigin(env: Env, workspace: string): string | null {
  try {
    const cfg: unknown = JSON.parse(env(`TEAM_IDEASOFT_${workspace.toUpperCase().replaceAll("-", "_")}`) ?? "");
    if (!object(cfg) || typeof cfg.origin !== "string") return null;
    const url = new URL(cfg.origin);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
        !["/", "/admin-api", "/admin-api/"].includes(url.pathname) ||
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(url.hostname) ||
        /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function rpcCaller(supabase: string, key: string, request: typeof fetch) {
  return async (name: string, args: Row) => {
    const response = await request(`${supabase}/rest/v1/rpc/${name}`, {
      method: "POST", headers: { apikey: key, "Content-Type": "application/json",
        ...(!key.startsWith("sb_secret_") ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(args), redirect: "error", signal: signal(),
    });
    const body: unknown = await response.json().catch(() => null);
    return { ok: response.ok, body };
  };
}

/** IdeaSoft token yanıtını doğrular; beklenmeyen biçim reddedilir. */
export function parseTokens(value: unknown): Tokens | null {
  if (!object(value)) return null;
  const { access_token, refresh_token, expires_in } = value;
  if (typeof access_token !== "string" || access_token.length > 3000 || !tokenValue.test(access_token)) return null;
  if (typeof refresh_token !== "string" || refresh_token.length > 3000 || !tokenValue.test(refresh_token)) return null;
  if (typeof expires_in !== "number" || !Number.isSafeInteger(expires_in) || expires_in < 60 || expires_in > 31_536_000) return null;
  return { access_token, refresh_token, expires_in };
}

async function callback(url: URL, env: Env, request: typeof fetch): Promise<Response> {
  const state = url.searchParams.get("state") ?? "";
  if (!/^[a-f0-9]{64}$/.test(state)) return page("Bağlantı isteği geçersiz. Inside Manager'dan yeniden başlatın.", 400);
  const supabase = env("SUPABASE_URL")?.replace(/\/+$/, ""), secret = projectKey(env, "secret");
  if (!supabase || !secret) return page("Sunucu yapılandırması eksik. Daha sonra yeniden deneyin.", 503);
  const rpc = rpcCaller(supabase, secret, request);
  const stateHash = await sha256(state);
  const expired = () => page("Bağlantı isteği bulunamadı veya süresi doldu. Inside Manager'dan yeniden başlatın.", 410);
  try {
    const pending = await rpc("team_ideasoft_oauth_pending", { state_hash: stateHash });
    if (!pending.ok) return page("Bağlantı şu anda tamamlanamadı. Inside Manager'dan yeniden deneyin.", 503);
    const info = pending.body;
    if (!object(info) || typeof info.origin !== "string" || typeof info.client_id !== "string" ||
        typeof info.client_secret !== "string") return expired();

    const denied = url.searchParams.get("error");
    const code = url.searchParams.get("code") ?? "";
    const fail = async (reason: string, message: string, status: number) => {
      await rpc("team_ideasoft_oauth_fail", { state_hash: stateHash, reason }).catch(() => null);
      return page(message, status);
    };
    if (denied) return await fail(denied === "access_denied" ? "access_denied" : "authorization_failed",
      denied === "access_denied" ? "IdeaSoft panelinde izin verilmedi. Bağlantı kurulmadı."
        : "IdeaSoft yetkilendirmeyi tamamlamadı. Inside Manager'dan yeniden deneyin.", 400);
    if (!code || code.length > 2000 || !credential.test(code)) return await fail("authorization_failed",
      "IdeaSoft yetki kodu alınamadı. Inside Manager'dan yeniden deneyin.", 400);

    const response = await request(`${info.origin}/oauth/v2/token`, {
      method: "POST", redirect: "error", signal: signal(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: info.client_id, client_secret: info.client_secret,
        code, redirect_uri: `${supabase}${functionPath}`,
      }),
    });
    const body: unknown = await response.json().catch(() => null);
    const tokens = response.ok ? parseTokens(body) : null;
    if (!tokens) {
      const reason = object(body) && typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error) ? body.error : "token_exchange_failed";
      return await fail(reason, reason === "invalid_client"
        ? "Client ID ya da Client Secret hatalı. Değerleri panelden yeniden kopyalayıp Inside Manager'dan tekrar deneyin."
        : reason === "redirect_uri_mismatch"
          ? "Paneldeki Redirect URL eşleşmiyor. Inside Manager'ın gösterdiği adresi API kaydına aynen yazın."
          : "IdeaSoft token vermedi. Inside Manager'dan yeniden deneyin.", 400);
    }
    const saved = await rpc("team_ideasoft_oauth_complete", {
      state_hash: stateHash, access_token: tokens.access_token, new_refresh_token: tokens.refresh_token, expires_in: tokens.expires_in,
    });
    if (!saved.ok) return page("Bağlantı kaydedilemedi. Inside Manager'dan yeniden deneyin.", 503);
    return page("IdeaSoft bağlantısı kuruldu. Bu sekmeyi kapatıp Inside Manager'a dönebilirsiniz.");
  } catch {
    return page("Bağlantı şu anda tamamlanamadı. Inside Manager'dan yeniden deneyin.", 502);
  }
}

export async function handleIdeasoftOauth(req: Request, env: Env, request: typeof fetch = fetch): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET") return callback(url, env, request);
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "sign_in_required" }, 401);

  let input: Row;
  try {
    const text = await req.text();
    if (text.length > 4096) return reply({ error: "invalid_request" }, 400);
    const parsed: unknown = JSON.parse(text);
    if (!object(parsed)) throw new Error();
    input = parsed;
  } catch { return reply({ error: "invalid_request" }, 400); }
  const { workspace, operation } = input;
  if (typeof workspace !== "string" || !workspaceId.test(workspace) || (operation !== "begin" && operation !== "status")) {
    return reply({ error: "invalid_request" }, 400);
  }
  const allowed = operation === "begin" ? ["workspace", "operation", "client_id", "client_secret"] : ["workspace", "operation"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) return reply({ error: "invalid_request" }, 400);
  let clientId = "", clientSecret = "";
  if (operation === "begin") {
    if (typeof input.client_id !== "string" || typeof input.client_secret !== "string") return reply({ error: "invalid_request" }, 400);
    clientId = input.client_id.trim();
    clientSecret = input.client_secret.trim();
    if (!clientId || clientId.length > 200 || !credential.test(clientId) ||
        !clientSecret || clientSecret.length > 400 || !credential.test(clientSecret)) return reply({ error: "invalid_request" }, 400);
  }

  const supabase = env("SUPABASE_URL")?.replace(/\/+$/, "");
  const publishable = projectKey(env, "publishable"), secret = projectKey(env, "secret");
  if (!supabase || !publishable || !secret) return reply({ error: "service_unavailable" }, 503);
  try {
    const headers = { apikey: publishable, Authorization: authorization };
    const auth = await request(`${supabase}/auth/v1/user`, { headers, redirect: "error", signal: signal() });
    if (!auth.ok) return reply({ error: auth.status >= 500 ? "auth_unavailable" : "sign_in_required" }, auth.status >= 500 ? 503 : 401);
    const user: unknown = await auth.json();
    if (!object(user) || typeof user.id !== "string" || !workspaceId.test(user.id)) return reply({ error: "sign_in_required" }, 401);
    const filters = new URLSearchParams({ select: "role", workspace_id: `eq.${workspace}`, user_id: `eq.${user.id}`, limit: "1" });
    const membership = await request(`${supabase}/rest/v1/workspace_members?${filters}`, { headers, redirect: "error", signal: signal() });
    const members: unknown = membership.ok ? await membership.json() : null;
    if (!Array.isArray(members)) return reply({ error: "membership_unavailable" }, 503);
    const role = members[0]?.role;
    if (role !== "owner" && role !== "editor") return reply({ error: "integration_access_denied" }, 403);
    if (operation === "begin" && role !== "owner") return reply({ error: "ideasoft_oauth_owner_required" }, 403);

    const rpc = rpcCaller(supabase, secret, request);
    const redirectUri = `${supabase}${functionPath}`;
    const target = workspace.toLowerCase();
    if (operation === "status") {
      const status = await rpc("team_ideasoft_oauth_status", { target_workspace: target });
      if (!status.ok || !object(status.body)) return reply({ error: "ideasoft_oauth_unavailable" }, 503);
      return reply({ ...status.body, redirect_uri: redirectUri, store_configured: storeOrigin(env, workspace) !== null });
    }
    const base = storeOrigin(env, workspace);
    if (!base) return reply({ error: "ideasoft_store_not_configured" }, 409);
    const state = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const started = await rpc("team_ideasoft_oauth_begin", {
      target_workspace: target, target_owner: user.id, target_origin: base,
      new_client_id: clientId, new_client_secret: clientSecret, state_hash: await sha256(state),
    });
    if (!started.ok) {
      const code = object(started.body) ? started.body.code : null;
      return code === "42501" ? reply({ error: "ideasoft_oauth_owner_required" }, 403) : reply({ error: "ideasoft_oauth_unavailable" }, 503);
    }
    const authorize = new URL(`${base}/panel/auth`);
    authorize.search = new URLSearchParams({ client_id: clientId, response_type: "code", state, redirect_uri: redirectUri }).toString();
    return reply({ authorize_url: authorize.toString(), redirect_uri: redirectUri });
  } catch { return reply({ error: "ideasoft_oauth_unavailable" }, 503); }
}
