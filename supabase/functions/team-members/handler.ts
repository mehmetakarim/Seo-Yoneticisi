// Çalışma alanı yöneticisinin (owner) ekibe üye eklemesi.
// Hesap yoksa geçici parolayla açılır ve ilk girişte parolayı değiştirmesi istenir; hesap varsa
// parolasına dokunulmadan yalnızca üyelik eklenir. Üyelik yazılamazsa yeni açılan hesap silinir.
const workspaceId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const emailFormat = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const roles = new Set(["owner", "editor", "viewer"]);
const maxInputBytes = 4 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

type Env = (name: string) => string | undefined;
type JsonObject = Record<string, unknown>;
type Input = { workspace: string; email: string; display_name: string; password: string; role: string };

class BodyLimitError extends Error {}

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: cors });
}

function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readJson(source: Request | Response, limit: number): Promise<unknown> {
  if (Number(source.headers.get("content-length")) > limit) throw new BodyLimitError();
  const text = await source.text();
  if (new TextEncoder().encode(text).byteLength > limit) throw new BodyLimitError();
  return JSON.parse(text);
}

export function memberInput(value: unknown): Input | null {
  if (!object(value)) return null;
  const keys = Object.keys(value).sort().join(",");
  if (keys !== "display_name,email,password,role,workspace") return null;
  const { workspace, email, display_name, password, role } = value;
  if (typeof workspace !== "string" || !workspaceId.test(workspace)) return null;
  if (typeof email !== "string") return null;
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail.length > 254 || !emailFormat.test(cleanEmail)) return null;
  if (typeof display_name !== "string") return null;
  const name = display_name.trim();
  // deno-lint-ignore no-control-regex
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  if (typeof password !== "string" || password.length < 10 || password.length > 72) return null;
  if (typeof role !== "string" || !roles.has(role)) return null;
  return { workspace, email: cleanEmail, display_name: name, password, role };
}

function projectKey(env: Env, kind: "publishable" | "secret"): string | undefined {
  try {
    const keys = JSON.parse(env(`SUPABASE_${kind.toUpperCase()}_KEYS`) ?? "{}");
    if (typeof keys?.default === "string" && keys.default.startsWith(`sb_${kind}_`)) return keys.default;
  } catch { /* Older projects expose legacy keys separately. */ }
  return env(kind === "secret" ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_ANON_KEY");
}

function serverHeaders(key: string): Record<string, string> {
  return { apikey: key, "Content-Type": "application/json",
    ...(!key.startsWith("sb_secret_") ? { Authorization: `Bearer ${key}` } : {}) };
}

async function ownerOf(
  url: string, headers: HeadersInit, workspace: string, request: typeof fetch,
): Promise<string | Response> {
  const options = { headers, redirect: "error" as const, signal: AbortSignal.timeout(8_000) };
  try {
    const auth = await request(`${url}/auth/v1/user`, options);
    if (!auth.ok) return auth.status === 400 || auth.status === 401 || auth.status === 403
      ? reply({ error: "sign_in_required" }, 401)
      : reply({ error: "auth_unavailable" }, 503);
    const user = await readJson(auth, 64 * 1024);
    if (!object(user) || typeof user.id !== "string" || !workspaceId.test(user.id)) {
      return reply({ error: "sign_in_required" }, 401);
    }
    const params = new URLSearchParams({ select: "role", workspace_id: `eq.${workspace}`, user_id: `eq.${user.id}`, limit: "1" });
    const membership = await request(`${url}/rest/v1/workspace_members?${params}`, options);
    if (!membership.ok) return reply({ error: "membership_unavailable" }, 503);
    const rows = await readJson(membership, 8 * 1024);
    if (!Array.isArray(rows)) return reply({ error: "membership_unavailable" }, 503);
    return rows[0]?.role === "owner" ? user.id : reply({ error: "member_admin_owner_required" }, 403);
  } catch {
    return reply({ error: "membership_unavailable" }, 503);
  }
}

async function rpc(url: string, key: string, name: string, args: JsonObject, request: typeof fetch) {
  const response = await request(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", headers: serverHeaders(key), body: JSON.stringify(args),
    redirect: "error", signal: AbortSignal.timeout(8_000),
  });
  const body = await readJson(response, 16 * 1024).catch(() => null);
  return { ok: response.ok, status: response.status, body };
}

export async function handleTeamMembers(req: Request, env: Env, request: typeof fetch = fetch): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "sign_in_required" }, 401);

  let input: Input | null;
  try {
    input = memberInput(await readJson(req, maxInputBytes));
  } catch (error) {
    return error instanceof BodyLimitError ? reply({ error: "request_too_large" }, 413) : reply({ error: "invalid_request" }, 400);
  }
  if (!input) return reply({ error: "invalid_request" }, 400);

  const url = env("SUPABASE_URL")?.replace(/\/+$/, "");
  const publishable = projectKey(env, "publishable");
  const secret = projectKey(env, "secret");
  if (!url || !publishable || !secret) return reply({ error: "service_unavailable" }, 503);

  const actor = await ownerOf(url, { apikey: publishable, Authorization: authorization }, input.workspace, request);
  if (actor instanceof Response) return actor;

  let created: string | null = null;
  try {
    const exists = await rpc(url, secret, "team_admin_account_exists", { target_email: input.email }, request);
    if (!exists.ok || typeof exists.body !== "boolean") return reply({ error: "service_unavailable" }, 503);

    if (!exists.body) {
      const response = await request(`${url}/auth/v1/admin/users`, {
        method: "POST", headers: serverHeaders(secret), redirect: "error", signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          email: input.email, password: input.password, email_confirm: true,
          user_metadata: { display_name: input.display_name, must_change_password: true },
        }),
      });
      const body = await readJson(response, 64 * 1024).catch(() => null);
      const code = object(body) ? body.error_code ?? body.code : null;
      if (!response.ok) {
        if (code === "weak_password") return reply({ error: "weak_password" }, 400);
        if (code !== "email_exists") return reply({ error: "account_create_failed" }, 503);
        // Aynı anda başka bir istekle açılmış; mevcut hesap gibi devam edilir.
      } else if (object(body) && typeof body.id === "string" && workspaceId.test(body.id)) {
        created = body.id;
      } else {
        return reply({ error: "account_create_failed" }, 503);
      }
    }

    const added = await rpc(url, secret, "team_admin_add_member", {
      target_workspace: input.workspace, actor, target_email: input.email, next_role: input.role,
    }, request);
    if (added.ok && object(added.body) && typeof added.body.user_id === "string") {
      const result = { user_id: added.body.user_id, role: input.role, created: created !== null };
      created = null;
      return reply(result);
    }
    const code = object(added.body) ? added.body.code : null;
    if (code === "23505") return reply({ error: "already_member" }, 409);
    if (code === "42501") return reply({ error: "member_admin_owner_required" }, 403);
    return reply({ error: "service_unavailable" }, 503);
  } catch {
    return reply({ error: "service_unavailable" }, 503);
  } finally {
    if (created) {
      // Üyelik yazılamadıysa açılan hesabı geride bırakma.
      await request(`${url}/auth/v1/admin/users/${created}`, {
        method: "DELETE", headers: serverHeaders(secret), redirect: "error", signal: AbortSignal.timeout(8_000),
      }).catch(() => {});
    }
  }
}
