import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { handleIdeasoftOauth, parseTokens } from "./handler.ts";

const workspace = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const store = "https://magaza.myideasoft.com";
const secret = "sb_secret_synthetic-test-server";
const redirect = "https://project.supabase.co/functions/v1/team-ideasoft-oauth";
const state = "ab".repeat(32);
const stateHash = createHash("sha256").update(state).digest("hex");

type Options = {
  role?: string | null; configured?: boolean; pending?: unknown;
  token?: () => Response; rpcStatus?: Record<string, number>;
};
function fixture(options: Options = {}) {
  const calls: { url: string; method: string; headers: Headers; body: string }[] = [];
  const env: Record<string, string | undefined> = {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_synthetic" }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: secret }),
    [`TEAM_IDEASOFT_${workspace.replaceAll("-", "_")}`]: options.configured === false ? undefined : JSON.stringify({ origin: store, token: "legacy" }),
  };
  const transport = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? "GET", headers: new Headers(init.headers), body: String(init.body ?? "") });
    const rpc = /\/rpc\/(team_ideasoft_oauth_\w+)$/.exec(url)?.[1];
    if (rpc && options.rpcStatus?.[rpc]) return Response.json({ code: "XX000" }, { status: options.rpcStatus[rpc] });
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: user });
    if (url.includes("/workspace_members?")) return Response.json(options.role === null ? [] : [{ role: options.role ?? "owner" }]);
    if (rpc === "team_ideasoft_oauth_status") return Response.json({ connected: true, needs_reauth: false, pending: false });
    if (rpc === "team_ideasoft_oauth_pending") return Response.json(options.pending === undefined
      ? { workspace, origin: store, client_id: "client-1", client_secret: "secret-1" } : options.pending);
    if (rpc) return Response.json(null);
    if (url === `${store}/oauth/v2/token`) return options.token ? options.token()
      : Response.json({ access_token: "access-1", refresh_token: "refresh-1", expires_in: 86400, token_type: "bearer" });
    return new Response("unexpected", { status: 500 });
  };
  const post = (body: unknown, headers: Record<string, string> = { Authorization: "Bearer user-session" }) =>
    handleIdeasoftOauth(new Request(redirect, { method: "POST", headers, body: JSON.stringify(body) }), (name) => env[name], transport as typeof fetch);
  const get = (query: string) => handleIdeasoftOauth(new Request(`${redirect}?${query}`), (name) => env[name], transport as typeof fetch);
  const rpcBody = (name: string) => JSON.parse(calls.find(({ url }) => url.endsWith(`/rpc/${name}`))?.body ?? "null");
  return { calls, post, get, rpcBody };
}

test("begin stores a hashed one-time state and returns the IdeaSoft authorization address", async () => {
  const f = fixture();
  const response = await f.post({ workspace, operation: "begin", client_id: " client-1 ", client_secret: "secret-1" });
  assert.equal(response.status, 200);
  const { authorize_url, redirect_uri } = await response.json();
  assert.equal(redirect_uri, redirect);
  const url = new URL(authorize_url);
  assert.equal(url.origin + url.pathname, `${store}/panel/auth`);
  assert.deepEqual([url.searchParams.get("client_id"), url.searchParams.get("response_type"), url.searchParams.get("redirect_uri")],
    ["client-1", "code", redirect]);
  const sent = url.searchParams.get("state")!;
  assert.match(sent, /^[a-f0-9]{64}$/);
  assert.equal(authorize_url.includes("secret-1"), false);
  const begin = f.rpcBody("team_ideasoft_oauth_begin");
  assert.deepEqual(begin, {
    target_workspace: workspace, target_owner: user, target_origin: store, new_client_id: "client-1",
    new_client_secret: "secret-1", state_hash: createHash("sha256").update(sent).digest("hex"),
  });
  // Ham state veritabanına gitmez; yalnızca özeti saklanır.
  assert.equal(JSON.stringify(begin).includes(sent), false);
});

test("only a signed-in owner can begin; editors may read status; bad input never reaches Supabase", async () => {
  const begin = { workspace, operation: "begin", client_id: "c", client_secret: "s" };
  assert.equal((await fixture({ role: "editor" }).post(begin)).status, 403);
  assert.equal((await fixture({ role: "viewer" }).post(begin)).status, 403);
  assert.equal((await fixture({ role: null }).post({ workspace, operation: "status" })).status, 403);
  assert.equal((await fixture().post(begin, {})).status, 401);
  const editor = await fixture({ role: "editor" }).post({ workspace, operation: "status" });
  assert.deepEqual(await editor.json(), { connected: true, needs_reauth: false, pending: false, redirect_uri: redirect, store_configured: true });
  for (const bad of [{ ...begin, client_secret: "has space" }, { ...begin, extra: 1 }, { workspace, operation: "refresh" },
    { workspace: "x", operation: "status" }, { workspace, operation: "status", client_id: "c" }]) {
    const f = fixture();
    assert.equal((await f.post(bad)).status, 400);
    assert.equal(f.calls.length, 0);
  }
  const unconfigured = await fixture({ configured: false }).post(begin);
  assert.equal(unconfigured.status, 409);
  assert.equal((await unconfigured.json()).error, "ideasoft_store_not_configured");
});

test("the callback exchanges the code at once and stores the tokens without echoing them", async () => {
  const f = fixture();
  const response = await f.get(`state=${state}&code=the-code`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type")!, /^text\/plain/);
  const text = await response.text();
  assert.match(text, /bağlantısı kuruldu/);
  assert.equal(/access-1|refresh-1|secret-1|the-code/.test(text), false);
  assert.deepEqual(f.rpcBody("team_ideasoft_oauth_pending"), { state_hash: stateHash });
  const exchange = f.calls.find(({ url }) => url.endsWith("/oauth/v2/token"))!;
  assert.deepEqual(Object.fromEntries(new URLSearchParams(exchange.body)), {
    grant_type: "authorization_code", client_id: "client-1", client_secret: "secret-1", code: "the-code", redirect_uri: redirect,
  });
  assert.deepEqual(f.rpcBody("team_ideasoft_oauth_complete"), {
    state_hash: stateHash, access_token: "access-1", new_refresh_token: "refresh-1", expires_in: 86400,
  });
  // Sunucu anahtarı yalnızca Supabase'e gider, IdeaSoft'a gitmez.
  assert.equal(exchange.headers.get("apikey"), null);
});

test("unknown, denied and failed callbacks never store tokens and explain what to fix", async () => {
  const stored = (f: ReturnType<typeof fixture>) => f.calls.some(({ url }) => url.endsWith("team_ideasoft_oauth_complete"));
  const unknown = fixture({ pending: null });
  assert.equal((await unknown.get(`state=${state}&code=x`)).status, 410);
  assert.equal(unknown.calls.some(({ url }) => url.includes("/oauth/v2/token")), false);
  const malformed = fixture();
  assert.equal((await malformed.get("state=short&code=x")).status, 400);
  assert.equal(malformed.calls.length, 0);

  const denied = fixture();
  assert.match(await (await denied.get(`state=${state}&error=access_denied`)).text(), /izin verilmedi/);
  assert.deepEqual(denied.rpcBody("team_ideasoft_oauth_fail"), { state_hash: stateHash, reason: "access_denied" });
  assert.equal(stored(denied), false);

  const wrongSecret = fixture({ token: () => Response.json({ error: "invalid_client", error_description: "x" }, { status: 400 }) });
  assert.match(await (await wrongSecret.get(`state=${state}&code=x`)).text(), /Client ID ya da Client Secret hatalı/);
  assert.equal(wrongSecret.rpcBody("team_ideasoft_oauth_fail").reason, "invalid_client");
  const mismatch = fixture({ token: () => Response.json({ error: "redirect_uri_mismatch" }, { status: 400 }) });
  assert.match(await (await mismatch.get(`state=${state}&code=x`)).text(), /Redirect URL eşleşmiyor/);
  const odd = fixture({ token: () => Response.json({ access_token: "a", expires_in: 86400 }) });
  assert.equal((await odd.get(`state=${state}&code=x`)).status, 400);
  assert.equal(stored(odd), false);
  const saveFails = fixture({ rpcStatus: { team_ideasoft_oauth_complete: 503 } });
  assert.equal((await saveFails.get(`state=${state}&code=x`)).status, 503);
});

test("token replies are accepted only in the documented shape", () => {
  const ok = { access_token: "OGE3Mzkx", refresh_token: "NjczY2E2", expires_in: 86400, token_type: "bearer", scope: "x" };
  assert.deepEqual(parseTokens(ok), { access_token: "OGE3Mzkx", refresh_token: "NjczY2E2", expires_in: 86400 });
  for (const bad of [null, [], { ...ok, access_token: "a b" }, { ...ok, refresh_token: 1 }, { ...ok, expires_in: 5 }, { ...ok, expires_in: "86400" }]) {
    assert.equal(parseTokens(bad), null);
  }
});
