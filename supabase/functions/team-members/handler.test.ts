import assert from "node:assert/strict";
import { test } from "node:test";
import { handleTeamMembers, memberInput } from "./handler.ts";

const workspace = "11111111-1111-4111-8111-111111111111";
const owner = "33333333-3333-4333-8333-333333333333";
const created = "44444444-4444-4444-8444-444444444444";
const secret = "sb_secret_synthetic-test-server";
const valid = { workspace, email: " Yeni.Kisi@Example.com ", display_name: " Yeni Kişi ", password: "gecici-parola-1", role: "editor" };

type Options = {
  role?: string | null;
  authStatus?: number;
  exists?: boolean;
  createStatus?: number;
  createBody?: object;
  add?: { status: number; body: object };
};

function fixture(options: Options = {}) {
  const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const env: Record<string, string> = {
    SUPABASE_URL: "https://workspace.supabase.co/",
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_synthetic" }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: secret }),
  };
  const transport = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url: url.pathname + url.search, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body });
    if (url.pathname === "/auth/v1/user") {
      return options.authStatus ? new Response("{}", { status: options.authStatus }) : Response.json({ id: owner });
    }
    if (url.pathname === "/rest/v1/workspace_members") {
      return Response.json(options.role === null ? [] : [{ role: options.role ?? "owner" }]);
    }
    if (url.pathname === "/rest/v1/rpc/team_admin_account_exists") return Response.json(options.exists ?? false);
    if (url.pathname === "/auth/v1/admin/users" && init.method === "POST") {
      return Response.json(options.createBody ?? { id: created }, { status: options.createStatus ?? 200 });
    }
    if (url.pathname === "/rest/v1/rpc/team_admin_add_member") {
      const add = options.add ?? { status: 200, body: { user_id: created, role: body.next_role } };
      return Response.json(add.body, { status: add.status });
    }
    if (url.pathname === `/auth/v1/admin/users/${created}` && init.method === "DELETE") return new Response(null, { status: 200 });
    return new Response("not found", { status: 404 });
  };
  const call = (payload: unknown = valid, headers: Record<string, string> = { Authorization: "Bearer user-token" }) =>
    handleTeamMembers(new Request("https://edge.example/team-members", { method: "POST", headers, body: JSON.stringify(payload) }),
      (name) => env[name], transport as typeof fetch);
  return { calls, call, env };
}

test("input is normalised and anything unexpected is rejected", () => {
  assert.deepEqual(memberInput(valid), { ...valid, email: "yeni.kisi@example.com", display_name: "Yeni Kişi" });
  for (const bad of [
    { ...valid, role: "admin" }, { ...valid, workspace: "x" }, { ...valid, email: "kisi" },
    { ...valid, password: "kisa" }, { ...valid, password: "x".repeat(73) }, { ...valid, display_name: "  " },
    { ...valid, display_name: "a\u0007b" }, { ...valid, extra: true }, null, [],
  ]) assert.equal(memberInput(bad), null, JSON.stringify(bad));
});

test("a new account is created with a temporary password and added to the workspace", async () => {
  const { calls, call } = fixture();
  const response = await call();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { user_id: created, role: "editor", created: true });
  const create = calls.find(c => c.url === "/auth/v1/admin/users")!;
  assert.deepEqual(create.body, {
    email: "yeni.kisi@example.com", password: "gecici-parola-1", email_confirm: true,
    user_metadata: { display_name: "Yeni Kişi", must_change_password: true },
  });
  assert.equal(create.headers.apikey, secret);
  assert.equal(create.headers.Authorization, undefined);
  const add = calls.find(c => c.url === "/rest/v1/rpc/team_admin_add_member")!;
  assert.deepEqual(add.body, { target_workspace: workspace, actor: owner, target_email: "yeni.kisi@example.com", next_role: "editor" });
  // Oturum doğrulaması çağıranın belirteciyle, sunucu anahtarı olmadan yapılır.
  const auth = calls.find(c => c.url === "/auth/v1/user")!;
  assert.equal(auth.headers.Authorization, "Bearer user-token");
  assert.notEqual(auth.headers.apikey, secret);
  assert.ok(!calls.some(c => c.method === "DELETE"));
});

test("an existing account keeps its password and is only added as a member", async () => {
  const { calls, call } = fixture({ exists: true });
  const response = await call();
  assert.deepEqual(await response.json(), { user_id: created, role: "editor", created: false });
  assert.ok(!calls.some(c => c.url.startsWith("/auth/v1/admin/users")));
});

test("only signed-in workspace owners can add members", async () => {
  for (const [options, status, error] of [
    [{ role: "editor" }, 403, "member_admin_owner_required"],
    [{ role: null }, 403, "member_admin_owner_required"],
    [{ authStatus: 401 }, 401, "sign_in_required"],
  ] as const) {
    const { calls, call } = fixture(options);
    const response = await call();
    assert.equal(response.status, status);
    assert.equal((await response.json()).error, error);
    assert.ok(!calls.some(c => c.url.includes("admin") || c.url.includes("rpc/")), "no server-key call");
  }
  const { call } = fixture();
  assert.equal((await call(valid, {})).status, 401);
});

test("a failed membership write removes the account it just created", async () => {
  const { calls, call } = fixture({ add: { status: 500, body: { code: "XX000" } } });
  const response = await call();
  assert.equal(response.status, 503);
  assert.ok(calls.some(c => c.method === "DELETE" && c.url === `/auth/v1/admin/users/${created}`));
});

test("duplicates, weak passwords and concurrent sign-ups map to clear errors", async () => {
  {
    const { calls, call } = fixture({ exists: true, add: { status: 409, body: { code: "23505" } } });
    const response = await call();
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "already_member");
    assert.ok(!calls.some(c => c.method === "DELETE"), "existing account is never deleted");
  }
  {
    const { call } = fixture({ createStatus: 422, createBody: { error_code: "weak_password" } });
    const response = await call();
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "weak_password");
  }
  {
    const { calls, call } = fixture({ createStatus: 422, createBody: { error_code: "email_exists" } });
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).created, false);
    assert.ok(!calls.some(c => c.method === "DELETE"));
  }
});

test("invalid requests never reach Supabase", async () => {
  const { calls, call } = fixture();
  assert.equal((await call({ ...valid, role: "admin" })).status, 400);
  assert.equal(calls.length, 0);
  const options = await handleTeamMembers(new Request("https://edge.example/team-members", { method: "OPTIONS" }), () => undefined);
  assert.equal(options.status, 200);
  const get = await handleTeamMembers(new Request("https://edge.example/team-members"), () => undefined);
  assert.equal(get.status, 405);
});
