import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { handleCatalogRefresh } from "./handler.ts";

const project = "https://catalog.example.test";
const endpoint = `${project}/functions/v1/team-catalog-refresh`;
const feedUrl = "https://store.example.test/feed.xml?source=fixture";
const workspace = "11111111-1111-4111-8111-111111111111";
const otherWorkspace = "22222222-2222-4222-8222-222222222222";
const user = "33333333-3333-4333-8333-333333333333";
const publishableKey = "sb_publishable_catalog_fixture";
const serviceKey = "sb_secret_catalog_fixture";
const owner = "Bearer owner-fixture";
const editor = "Bearer editor-fixture";
const viewer = "Bearer viewer-fixture";
const outsider = "Bearer nonmember-fixture";
const rejected = "Bearer rejected-fixture";
const authPath = "/auth/v1/user";
const membershipPath = "/rest/v1/workspace_members";
const statePath = "/rest/v1/team_catalog_state";
const rpcPath = "/rest/v1/rpc/team_replace_catalog";
const xml = `<products>
  <product><sku>A</sku><name>Ürün A</name><quantity>5</quantity><price1>12,50</price1></product>
  <product><sku>B</sku><name>Ürün B</name></product>
</products>`;

type Fixture = {
  env?: Record<string, string | undefined>;
  baseline?: () => Response;
  feed?: () => Response | Promise<Response>;
  publish?: () => Response;
};

function fixture(options: Fixture = {}) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const env: Record<string, string | undefined> = {
    SUPABASE_URL: project,
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: publishableKey }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: serviceKey }),
    TEAM_CATALOG_WORKSPACE_ID: workspace,
    TEAM_CATALOG_FEED_URL: feedUrl,
    TEAM_CATALOG_MIN_PRODUCTS: "2",
    ...options.env,
  };
  const roles = new Map([[owner, "owner"], [editor, "editor"], [viewer, "viewer"]]);
  const transport: typeof fetch = async (value, init) => {
    const url = new URL(String(value));
    calls.push({ url, init });
    if (url.href === feedUrl) return options.feed?.() ?? new Response(xml);
    if (url.origin !== project) throw new Error("Unexpected destination");
    const token = new Headers(init?.headers).get("authorization") ?? "";
    switch (url.pathname) {
      case authPath:
        return token === rejected ? Response.json({}, { status: 401 }) : Response.json({ id: user });
      case membershipPath: {
        const role = roles.get(token);
        return Response.json(role ? [{ role }] : []);
      }
      case statePath:
        return options.baseline?.() ?? Response.json([{ revision: 4 }]);
      case rpcPath:
        return options.publish?.() ?? Response.json((JSON.parse(String(init?.body)).expected_revision ?? 0) + 1);
      default:
        throw new Error("Unexpected request");
    }
  };
  const run = (input: Request) => handleCatalogRefresh(input, (name) => env[name], transport);
  const post = (body: unknown = { workspace }, authorization = owner, url = endpoint) => run(new Request(url, {
    method: "POST", headers: { authorization, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  const paths = () => calls.map(({ url }) => url.pathname);
  return { calls, paths, post, run };
}

test("authorizes the caller and reads the baseline before fetching only the configured XML", async () => {
  const { calls, paths, post } = fixture();
  const response = await post();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { revision: 5, products: 2 });
  assert.deepEqual(paths(), [authPath, membershipPath, statePath, "/feed.xml", rpcPath]);

  const [auth, member, state, feed, publish] = calls;
  for (const call of [auth, member]) {
    const headers = new Headers(call.init?.headers);
    assert.equal(call.url.origin, project);
    assert.equal(headers.get("authorization"), owner);
    assert.equal(headers.get("apikey"), publishableKey);
  }
  assert.equal(member.url.searchParams.get("workspace_id"), `eq.${workspace}`);
  assert.equal(member.url.searchParams.get("user_id"), `eq.${user}`);
  assert.equal(state.url.searchParams.get("workspace_id"), `eq.${workspace}`);
  assert.equal(feed.url.href, feedUrl);
  assert.equal(feed.init?.redirect, "error");
  assert.equal(Array.from(new Headers(feed.init?.headers)).length, 0);
  assert.equal(feed.init?.body, undefined);
  for (const call of [state, publish]) {
    const headers = new Headers(call.init?.headers);
    assert.equal(call.url.origin, project);
    assert.equal(headers.get("apikey"), serviceKey);
    assert.equal(headers.has("authorization"), false);
  }
  assert.equal(publish.init?.method, "POST");
  const snapshot = JSON.parse(String(publish.init?.body));
  assert.equal(snapshot.target_workspace, workspace);
  assert.equal(snapshot.expected_revision, 4);
  assert.deepEqual(snapshot.products.map(({ sku, facts }: { sku: string; facts: Record<string, unknown> }) =>
    [sku, facts.quantity, facts.price1]), [["A", 5, 12.5], ["B", null, null]]);
});

test("allows editors and first publication while rejecting viewers, nonmembers and invalid sessions", async () => {
  const initial = fixture({ baseline: () => Response.json([]) });
  assert.deepEqual(await (await initial.post({ workspace }, editor)).json(), { revision: 1, products: 2 });
  assert.equal(JSON.parse(String(initial.calls.at(-1)?.init?.body)).expected_revision, null);

  for (const [token, status, paths] of [
    [viewer, 403, [authPath, membershipPath]],
    [outsider, 403, [authPath, membershipPath]],
    [rejected, 401, [authPath]],
    ["", 401, []],
  ] as const) {
    const request = fixture();
    assert.equal((await request.post({ workspace }, token)).status, status);
    assert.deepEqual(request.paths(), paths);
  }
  const other = fixture();
  assert.equal((await other.post({ workspace: otherWorkspace })).status, 403);
  assert.deepEqual(other.paths(), []);
});

test("refuses URL, payload and expected revision overrides from the desktop", async () => {
  const request = fixture();
  for (const body of [
    { workspace, feed: "https://untrusted.example.test/feed.xml" },
    { workspace, products: [] },
    { workspace, expected_revision: 99 },
  ]) assert.equal((await request.post(body)).status, 400);
  assert.equal((await request.post({ workspace }, owner, `${endpoint}?feed=${encodeURIComponent(feedUrl)}`)).status, 404);
  assert.deepEqual(request.paths(), []);
});

test("leaves the catalogue untouched when the baseline or feed is invalid", async () => {
  const offline = fixture({ baseline: () => new Response(null, { status: 503 }) });
  assert.equal((await offline.post()).status, 503);
  assert.deepEqual(offline.paths(), [authPath, membershipPath, statePath]);
  for (const makeFeed of [
    () => new Response("<products><product><sku>A</sku>"),
    () => new Response("<products><product><sku>A</sku><name>Ürün</name></product></products>"),
    () => new Response(xml, { headers: { "content-length": String(8 * 1024 * 1024 + 1) } }),
  ]) {
    const request = fixture({ feed: makeFeed });
    const response = await request.post();
    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), { error: "catalog_feed_invalid" });
    assert.deepEqual(request.paths(), [authPath, membershipPath, statePath, "/feed.xml"]);
  }
});

test("reports a scheduled publication race without retrying the stale snapshot", async () => {
  for (const makeReply of [
    () => new Response(null, { status: 409 }),
    () => Response.json({ code: "40001", details: serviceKey }, { status: 500 }),
  ]) {
    const request = fixture({ publish: makeReply });
    const response = await request.post();
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "catalog_revision_conflict" });
    assert.deepEqual(request.paths(), [authPath, membershipPath, statePath, "/feed.xml", rpcPath]);
  }
  const request = fixture({ publish: () => Response.json(7) });
  const response = await request.post();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "catalog_publication_unconfirmed" });
});

test("coalesces simultaneous authorized requests and still checks access for each caller", { timeout: 3_000 }, async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<Response>();
  const request = fixture({ feed: () => { started.resolve(); return release.promise; } });
  const first = request.post();
  await started.promise;
  const second = request.post({ workspace }, editor);
  try {
    assert.equal((await request.post({ workspace }, viewer)).status, 403);
    await setImmediate();
  } finally {
    release.resolve(new Response(xml));
  }

  for (const response of await Promise.all([first, second])) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { revision: 5, products: 2 });
  }
  const paths = request.paths();
  assert.equal(paths.filter((path) => path === authPath).length, 3);
  assert.equal(paths.filter((path) => path === membershipPath).length, 3);
  for (const path of [statePath, "/feed.xml", rpcPath]) assert.equal(paths.filter((entry) => entry === path).length, 1);
});
