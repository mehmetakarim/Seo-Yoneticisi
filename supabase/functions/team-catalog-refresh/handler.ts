import { parseCatalogFeed } from "./feed.ts";

const path = "/team-catalog-refresh";
const workspaceId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const maxFeedBytes = 8 * 1024 * 1024;
const maxSnapshotBytes = 4 * 1024 * 1024;

type Env = (name: string) => string | undefined;
type Reply = { body: { error: string } | { revision: number; products: number }; status: number };
const failure = (error: string, status: number): Reply => ({ body: { error }, status });
const json = ({ body, status }: Reply) => Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });
const isRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

class BodyLimitError extends Error {}

async function readText(source: Request | Response, limit: number): Promise<string> {
  if (Number(source.headers.get("content-length")) > limit) throw new BodyLimitError();
  const reader = source.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let content = "";
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return content + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new BodyLimitError();
      content += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

const readJson = async (source: Request | Response, limit: number) => JSON.parse(await readText(source, limit));

function apiKey(env: Env, kind: "publishable" | "secret"): string | undefined {
  try {
    const keys = JSON.parse(env(`SUPABASE_${kind.toUpperCase()}_KEYS`) ?? "{}");
    if (typeof keys?.default === "string" && keys.default.startsWith(`sb_${kind}_`)) return keys.default;
  } catch { /* Legacy projects expose the keys separately. */ }
  return env(kind === "publishable" ? "SUPABASE_ANON_KEY" : "SUPABASE_SERVICE_ROLE_KEY");
}

function configuredFeed(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && !url.username && !url.password && !url.hash) return url.href;
  } catch { /* Configuration errors must not reveal the URL. */ }
  return null;
}

function fetchOptions(timeout: number, headers?: HeadersInit): RequestInit {
  return { headers, redirect: "error", signal: AbortSignal.timeout(timeout) };
}

async function authorize(project: string, workspace: string, headers: HeadersInit, request: typeof fetch): Promise<Reply | null> {
  const unavailable = failure("catalog_auth_unavailable", 503);
  try {
    const response = await request(`${project}/auth/v1/user`, fetchOptions(8_000, headers));
    if ([400, 401, 403].includes(response.status)) return failure("sign_in_required", 401);
    if (!response.ok) return unavailable;
    const user = await readJson(response, 64 * 1024);
    if (typeof user?.id !== "string" || !workspaceId.test(user.id)) return failure("sign_in_required", 401);
    const query = new URLSearchParams({ workspace_id: `eq.${workspace}`, user_id: `eq.${user.id}`, select: "role", limit: "1" });
    const membership = await request(`${project}/rest/v1/workspace_members?${query}`, fetchOptions(8_000, headers));
    if (!membership.ok) return unavailable;
    const members = await readJson(membership, 4096);
    if (!Array.isArray(members)) return unavailable;
    const role = members[0]?.role;
    return role === "owner" || role === "editor" ? null : failure("catalog_access_denied", 403);
  } catch {
    return unavailable;
  }
}

async function refresh(project: string, workspace: string, feed: string, minimum: number, key: string,
  request: typeof fetch): Promise<Reply> {
  const headers = { apikey: key, ...(!key.startsWith("sb_secret_") ? { Authorization: `Bearer ${key}` } : {}) };
  const query = new URLSearchParams({ workspace_id: `eq.${workspace}`, select: "revision", limit: "1" });
  let baseline: number | null;
  try {
    const response = await request(`${project}/rest/v1/team_catalog_state?${query}`, fetchOptions(8_000, headers));
    if (!response.ok) return failure("catalog_read_unavailable", 503);
    const rows = await readJson(response, 4096);
    if (!Array.isArray(rows) || rows.length > 1 || (rows.length && !isRevision(rows[0]?.revision))) {
      return failure("catalog_read_unavailable", 503);
    }
    // Read this before fetching XML to reject a concurrent replacement by the scheduled publisher.
    baseline = rows[0]?.revision ?? null;
  } catch {
    return failure("catalog_read_unavailable", 503);
  }

  let xml: string;
  try {
    const response = await request(feed, fetchOptions(25_000));
    if (!response.ok) return failure("catalog_feed_unavailable", 502);
    xml = await readText(response, maxFeedBytes);
  } catch (error) {
    return error instanceof BodyLimitError ? failure("catalog_feed_invalid", 422) : failure("catalog_feed_unavailable", 502);
  }

  let snapshot: string;
  let count: number;
  try {
    const products = parseCatalogFeed(xml, minimum);
    count = products.length;
    snapshot = JSON.stringify({ target_workspace: workspace, expected_revision: baseline, products });
    if (new TextEncoder().encode(snapshot).byteLength > maxSnapshotBytes) return failure("catalog_feed_invalid", 422);
  } catch {
    return failure("catalog_feed_invalid", 422);
  }

  const unconfirmed = failure("catalog_publication_unconfirmed", 503);
  try {
    const response = await request(`${project}/rest/v1/rpc/team_replace_catalog`, {
      ...fetchOptions(12_000, { ...headers, "Content-Type": "application/json" }), method: "POST", body: snapshot,
    });
    const result = await readJson(response, 4096).catch(() => null);
    if (response.status === 409 || result?.code === "40001") return failure("catalog_revision_conflict", 409);
    if (!response.ok || !isRevision(result) || result !== (baseline ?? 0) + 1) return unconfirmed;
    return { body: { revision: result, products: count }, status: 200 };
  } catch {
    return unconfirmed;
  }
}

let inFlight: { project: string; workspace: string; result: Promise<Reply> } | undefined;

export async function handleCatalogRefresh(input: Request, env: Env, request: typeof fetch = fetch): Promise<Response> {
  const url = new URL(input.url);
  if ((url.pathname !== path && url.pathname !== `/functions/v1${path}`) || url.search) return json(failure("not_found", 404));
  if (input.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (input.method !== "POST") return json(failure("method_not_allowed", 405));
  const authorization = input.headers.get("Authorization") ?? "";
  if (authorization.length > 8192 || !/^Bearer \S+$/i.test(authorization)) return json(failure("sign_in_required", 401));

  const body = await readJson(input, 1024).catch(() => null);
  if (!body || typeof body.workspace !== "string" || !workspaceId.test(body.workspace) || Object.keys(body).length !== 1) {
    return json(failure("invalid_request", 400));
  }
  const workspace = body.workspace.toLowerCase();
  const configuredWorkspace = env("TEAM_CATALOG_WORKSPACE_ID")?.trim().toLowerCase();
  const project = env("SUPABASE_URL")?.replace(/\/+$/, "");
  const publicKey = apiKey(env, "publishable");
  if (!project || !publicKey || !configuredWorkspace || !workspaceId.test(configuredWorkspace)) {
    return json(failure("catalog_refresh_unconfigured", 503));
  }
  if (workspace !== configuredWorkspace) return json(failure("catalog_access_denied", 403));
  const denied = await authorize(project, workspace, { apikey: publicKey, Authorization: authorization }, request);
  if (denied) return json(denied);

  const feed = configuredFeed(env("TEAM_CATALOG_FEED_URL"));
  const secret = apiKey(env, "secret");
  const minimum = Number(env("TEAM_CATALOG_MIN_PRODUCTS"));
  if (!feed || !secret || !Number.isSafeInteger(minimum) || minimum < 1) return json(failure("catalog_refresh_unconfigured", 503));

  if (inFlight?.project === project && inFlight.workspace === workspace) return json(await inFlight.result);
  const result = refresh(project, workspace, feed, minimum, secret, request);
  inFlight = { project, workspace, result };
  try {
    return json(await result);
  } finally {
    if (inFlight?.result === result) inFlight = undefined;
  }
}
