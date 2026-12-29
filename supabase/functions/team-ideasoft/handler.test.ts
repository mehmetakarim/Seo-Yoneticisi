import { test } from "node:test";
import assert from "node:assert/strict";
import { handleIdeasoft, handleSalesCollector, setCartPauseForTests } from "./handler.ts";
setCartPauseForTests(0);

const workspace = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const anotherUser = "33333333-3333-4333-8333-333333333333";
const configuredOrigin = "https://merchant.example.com";
type MerchantFetch = (url: string, init?: RequestInit) => Response | Promise<Response>;
function fixture(options: { role?: string; member?: boolean; configured?: boolean; origin?: string; fallbackToken?: string | null; remoteStatus?: number; remoteBody?: unknown; expired?: boolean; merchant?: MerchantFetch; rpc?: MerchantFetch; tokenRpc?: MerchantFetch; pageRpc?: MerchantFetch; pageState?: MerchantFetch; inCatalog?: boolean; oauth?: MerchantFetch } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  // OAuth yenileme çağrıları ayrı tutulur; mevcut testler çağrı sırasına bakıyor.
  const oauthCalls: { url: string; init?: RequestInit }[] = [];
  const env = (key: string) => ({
    SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON_KEY: "public-key", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test-only"}',
    [`TEAM_IDEASOFT_${workspace.replaceAll("-", "_")}`]: options.configured === false ? undefined : JSON.stringify({ origin: options.origin ?? configuredOrigin, token: options.fallbackToken === undefined ? "server-only-token" : options.fallbackToken }),
  })[key];
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    if (/\/rpc\/team_ideasoft_oauth_|\/oauth\/v2\/token$/.test(url)) {
      oauthCalls.push({ url, init });
      return options.oauth ? options.oauth(url, init) : Response.json({ status: "none" });
    }
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) return Response.json({
      id: new Headers(init?.headers).get("Authorization") === "Bearer user-session" ? user : anotherUser,
    }, { status: options.expired ? 401 : 200 });
    if (url.includes("/workspace_members?")) return Response.json(options.member === false ? [] : [{ role: options.role ?? "editor" }]);
    if (url.includes("/rest/v1/team_catalog?")) return Response.json(options.inCatalog === false ? [] : [{ sku: "SKU-1" }]);
    if (url.endsWith("/rpc/team_record_ideasoft_push")) return options.rpc ? options.rpc(url, init) : Response.json(null);
    if (url.includes("/rest/v1/team_store_pages?")) return options.pageState ? options.pageState(url, init) : Response.json([]);
    if (/\/rpc\/team_(?:confirm_ideasoft_page(?:_publication)?|claim_ideasoft_page_create)$/.test(url)) {
      return options.pageRpc ? options.pageRpc(url, init) : Response.json(null, { status: 503 });
    }
    if (url.endsWith("/rpc/team_get_ideasoft_token") || url.endsWith("/rpc/team_set_ideasoft_token")) {
      return options.tokenRpc ? options.tokenRpc(url, init) : Response.json(null);
    }
    if (options.merchant) return options.merchant(url, init);
    return Response.json(options.remoteBody ?? [{ id: 7, sku: "SKU-1", name: "Product" }], { status: options.remoteStatus ?? 200 });
  };
  const run = (body: object = { operation: "health" }, authorized: boolean | string = true) => handleIdeasoft(new Request("https://function.example.com", {
    method: "POST", headers: authorized ? { Authorization: `Bearer ${authorized === true ? "user-session" : authorized}` } : {}, body: JSON.stringify({ workspace, ...body }),
  }), env, request);
  return { run, calls, oauthCalls };
}

test("missing or expired login never calls the merchant", async () => {
  const f = fixture();
  assert.equal((await f.run({}, false)).status, 401);
  assert.equal(f.calls.length, 0);
  const expired = fixture({ expired: true });
  assert.equal((await expired.run()).status, 401);
  assert.equal(expired.calls.length, 1);
});

test("nonmembers and viewers cannot use merchant integration credentials", async () => {
  for (const options of [{ member: false }, { role: "viewer" }]) {
    const f = fixture(options);
    assert.equal((await f.run()).status, 403);
    assert.equal(f.calls.length, 2);
  }
});

test("missing workspace configuration does not fall back to another workspace", async () => {
  const f = fixture({ configured: false });
  assert.deepEqual(await (await f.run()).json(), { configured: false });
  assert.equal(f.calls.length, 2);
});

test("health only reads the configured merchant and does not return its data or credential", async () => {
  const f = fixture();
  assert.deepEqual(await (await f.run({ operation: "health", url: "https://attacker.example.com", token: "attacker" })).json(), { configured: true, connected: true });
  const merchant = f.calls[3];
  assert.equal(merchant.url, "https://merchant.example.com/admin-api/products?limit=1");
  assert.equal(merchant.init?.method, "GET");
  assert.equal(merchant.init?.redirect, "error");
  assert.equal(new Headers(merchant.init?.headers).get("Authorization"), "Bearer server-only-token");
});

test("unsafe configured endpoints are rejected before sending credentials", async () => {
  for (const origin of ["http://merchant.example.com", "https://127.0.0.1", "https://[::1]", "https://localhost", "https://a.internal", "https://u:p@merchant.example.com", "https://merchant.example.com:444", "https://merchant.example.com/other", "https://merchant.example.com?next=x"]) {
    const f = fixture({ origin });
    assert.equal((await f.run()).status, 503, origin);
    assert.equal(f.calls.length, 2);
  }
});

test("unsupported writes, routes and pagination never reach external APIs", async () => {
  for (const body of [{ operation: "push" }, { operation: "product", id: "../users" }, { operation: "pages", kind: "__proto__", page: 1 }, { operation: "pages", kind: "brand", page: 501 }]) {
    const f = fixture();
    assert.equal((await f.run(body)).status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test("merchant errors are actionable and never echo upstream response bodies", async () => {
  for (const [remoteStatus, status, error] of [[401, 502, "ideasoft_credentials_rejected"], [403, 502, "ideasoft_credentials_rejected"], [404, 404, "ideasoft_not_found"], [429, 429, "ideasoft_rate_limited"], [503, 502, "ideasoft_unavailable"]] as const) {
    const f = fixture({ remoteStatus, remoteBody: { secret: "server-only-token" } });
    const response = await f.run();
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error });
  }
});

test("SKU search selects exact matches and projects only product fields", async () => {
  const f = fixture({ remoteBody: [{ id: 1, sku: "SKU-11" }, { id: 2, sku: " sku-1 ", privateField: "hidden", detail: { extraDetails: "table" } }] });
  const result = await (await f.run({ operation: "resolve", sku: "SKU-1" })).json();
  assert.equal(result.product.id, 2);
  assert.equal(result.product.extra_details, "table");
  assert.equal(result.product.privateField, undefined);
});

test("product response must match the requested ID", async () => {
  const f = fixture({ remoteBody: { id: 8 } });
  assert.equal((await f.run({ operation: "product", id: 7 })).status, 502);
});

test("blog title and nullable showcase content match the existing StorePage format", async () => {
  const f = fixture({ remoteBody: [{ id: 2, title: "Article", status: 0, slug: "article" }] });
  const result = await (await f.run({ operation: "pages", kind: "blog", page: 1 })).json();
  assert.equal(result.pages[0].name, "Article");
  assert.equal(result.pages[0].showcase_content, null);
  assert.equal(result.pages[0].status, 0);
  assert.equal(result.has_more, false);
  assert.equal(f.calls[3].url, "https://merchant.example.com/admin-api/blogs?limit=100&page=1");
});

const pageDraft = {
  name: "Pilot sayfası", slug: "pilot-sayfasi", pageTitle: "Örnek SEO", metaDescription: "Örnek açıklama",
  excerpt: "Kısa özet", content: "Birinci <satır>\nve devamı\n\nİkinci", publish: false,
};

test("shared creation uses the workspace token and the correct defaults for all three page kinds", async () => {
  for (const [kind, resource] of [["category", "categories"], ["brand", "brands"], ["blog", "blogs"]]) {
    const f = fixture({ pageRpc: (url) => Response.json(url.endsWith("create") ? true : 1), merchant: (url, init) => {
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer server-only-token");
      assert.equal(new URL(url).pathname, `/admin-api/${resource}`);
      if (init?.method === "GET") return Response.json([]);
      const body = JSON.parse(String(init?.body));
      return Response.json({ data: { id: 11, ...body } }, { status: 201 });
    } });
    const response = await f.run({ operation: "page_create", kind, draft: pageDraft });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.page.status, 0);
    assert.equal(result.page.name, pageDraft.name);
    assert.equal(result.facts_recorded, true);
    const [post] = f.calls.filter(({ url, init }) => url.startsWith(configuredOrigin) && init?.method === "POST");
    const body = JSON.parse(String(post.init?.body));
    if (kind === "category") assert.equal(body.hasChildren, 1);
    if (kind === "brand") assert.equal(body.displayShowcaseContent, 0);
    if (kind === "blog") {
      assert.equal(body.title, pageDraft.name);
      assert.equal(body.content, "<p>Birinci &lt;satır&gt;<br>ve devamı</p><p>İkinci</p>");
      assert.deepEqual(body.categories, []);
      assert.equal(body.displayShowcaseContent, undefined);
    }
    const record = f.calls.find(({ url }) => url.endsWith("/rpc/team_confirm_ideasoft_page"));
    assert.equal(JSON.parse(String(record?.init?.body)).track_seo, false);
  }
});

test("duplicate, claimed, and uncertain creations never send a second POST", async () => {
  for (const situation of ["duplicate", "claimed", "uncertain"] as const) {
    const f = fixture({
      pageRpc: () => Response.json(situation !== "claimed"),
      merchant: (_url, init) => init?.method === "POST" ? new Response(null, { status: 502 })
        : Response.json(situation === "duplicate" ? [{ id: 8, slug: pageDraft.slug }] : []),
    });
    const response = await f.run({ operation: "page_create", kind: "brand", draft: pageDraft });
    assert.equal(response.status, situation === "uncertain" ? 502 : 409);
    assert.equal(f.calls.filter(({ url, init }) => url.startsWith(configuredOrigin) && init?.method === "POST").length, situation === "uncertain" ? 1 : 0);
    if (situation === "uncertain") {
      assert.equal((await response.json()).error, "ideasoft_page_create_unconfirmed");
      assert.equal(f.calls.filter(({ url }) => url.endsWith("/rpc/team_claim_ideasoft_page_create")).length, 1);
    }
  }
});

const pagePublications = (calls: { url: string; init?: RequestInit }[]) =>
  calls.filter(({ url }) => url.endsWith("/rpc/team_confirm_ideasoft_page_publication"));

test("all three page kinds follow passive creation, shared SEO push, and publication in order", async () => {
  for (const [kind, resource] of [["category", "categories"], ["brand", "brands"], ["blog", "blogs"]] as const) {
    const path = `/admin-api/${resource}`;
    const id = 11;
    const state: {
      merchantPage?: Record<string, unknown>;
      sharedPage?: { kind: typeof kind; remote_id: number; revision: number; details: Record<string, unknown> };
    } = {};
    const f = fixture({
      pageState: () => Response.json(state.sharedPage ? [state.sharedPage] : []),
      pageRpc: (url, init) => {
        if (url.endsWith("/rpc/team_claim_ideasoft_page_create")) return Response.json(true);
        const { target_kind, target_id, confirmed_facts, track_seo } = JSON.parse(String(init?.body));
        assert.equal(target_kind, kind);
        assert.equal(target_id, id);
        assert.equal(confirmed_facts.status, state.merchantPage?.status);
        if (url.endsWith("_publication")) {
          assert.equal(confirmed_facts.status, 1);
          assert.equal(track_seo, false);
        }
        state.sharedPage = { kind, remote_id: id, revision: (state.sharedPage?.revision ?? 0) + 1,
          details: { ...state.sharedPage?.details, ...confirmed_facts } };
        return Response.json(state.sharedPage.revision);
      },
      merchant: (url, init) => {
        const pathname = new URL(url).pathname;
        if (pathname === path && init?.method === "GET") return Response.json([]);
        if (pathname === path && init?.method === "POST") {
          state.merchantPage = { id, ...JSON.parse(String(init.body)) };
          return Response.json({ data: state.merchantPage }, { status: 201 });
        }
        assert.equal(pathname, `${path}/${id}`);
        assert.ok(state.merchantPage);
        if (init?.method === "PUT") {
          assert.equal(new Headers(init.headers).get("If-Match"), '"page-etag"');
          Object.assign(state.merchantPage, JSON.parse(String(init.body)));
          return new Response(null, { status: 204 });
        }
        return Response.json(state.merchantPage, { headers: { ETag: '"page-etag"' } });
      },
    });

    const create = await f.run({ operation: "page_create", kind, draft: pageDraft });
    assert.equal(create.status, 200, kind);
    assert.equal((await create.json()).facts_recorded, true, kind);
    assert.ok(state.sharedPage);
    assert.equal(state.sharedPage.details.status, 0, kind);
    const originalBlogContent = state.merchantPage?.content;

    // The editor has saved the next draft revision to Supabase before sending it to the store.
    state.sharedPage.revision += 1;
    Object.assign(state.sharedPage.details, { draft_page_title: "Updated SEO title", draft_meta_description: "Updated SEO description" });
    const seo = await f.run({ operation: "page_push", kind, id, revision: state.sharedPage.revision });
    assert.equal(seo.status, 200, kind);
    assert.equal((await seo.json()).facts_recorded, true, kind);
    assert.equal(state.sharedPage.details.status, 0, kind);
    assert.equal(state.sharedPage.details.page_title, "Updated SEO title", kind);
    assert.equal(state.sharedPage.details.meta_description, "Updated SEO description", kind);
    assert.equal(pagePublications(f.calls).length, 0, kind);

    const publish = await f.run({ operation: "page_publish", kind, id, revision: state.sharedPage.revision });
    assert.equal(publish.status, 200, kind);
    assert.equal((await publish.json()).facts_recorded, true, kind);
    assert.equal(state.sharedPage.details.status, 1, kind);
    assert.equal(state.sharedPage.details.page_title, "Updated SEO title", kind);
    assert.equal(state.merchantPage?.content, originalBlogContent, kind);
    assert.equal(pagePublications(f.calls).length, 1, kind);

    const repeat = await f.run({ operation: "page_publish", kind, id, revision: state.sharedPage.revision });
    assert.equal(repeat.status, 200, kind);
    assert.equal((await repeat.json()).updated, false, kind);
    const merchantWrites = f.calls.filter(({ url, init }) => url.startsWith(configuredOrigin) && /^(POST|PUT)$/.test(init?.method ?? ""));
    assert.deepEqual(merchantWrites.map(({ init }) => init?.method), ["POST", "PUT", "PUT"], kind);
    assert.equal(pagePublications(f.calls).length, 1, kind);
  }
});

test("creating a live page starts tracking only after merchant readback confirms the status", async () => {
  for (const status of [1, 0, undefined]) {
    const f = fixture({ pageRpc: (url) => Response.json(url.endsWith("create") ? true : 1), merchant: (url, init) => {
      const page = { id: 11, title: pageDraft.name, slug: pageDraft.slug };
      if (init?.method === "POST") return Response.json(page, { status: 201 });
      if (url.endsWith("/11")) return Response.json({ ...page, status });
      return Response.json([]);
    } });
    const result = await f.run({ operation: "page_create", kind: "blog", draft: { ...pageDraft, publish: true } });
    assert.equal(result.status, status === undefined ? 502 : 200);
    assert.equal(pagePublications(f.calls).length, status === 1 ? 1 : 0);
    if (status !== undefined) assert.equal((await result.json()).page.status, status);
  }
});

function catalogWriteFixture(kind: "category" | "brand" | "blog", options: { revision?: number; role?: string; recordFails?: boolean; breaksReadback?: boolean } = {}) {
  const details = { name: "Page", slug: "page", draft_page_title: "Shared title", draft_meta_description: "ğ".repeat(170), draft_target_keyword: "Keyword", draft_showcase: "Text <source>" };
  const state = { id: 12, name: "Page", title: "Page", slug: "page", status: 0, pageTitle: "Old", content: "Untouched" };
  let recordFails = options.recordFails ?? false;
  const f = fixture({ role: options.role, pageState: () => Response.json([{ kind, remote_id: 12, revision: options.revision ?? 2, details }]),
    pageRpc: () => Response.json(recordFails ? null : 2, { status: recordFails ? 503 : 200 }),
    merchant: (_url, init) => {
      if (init?.method === "PUT") {
        if (!options.breaksReadback) Object.assign(state, JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      return Response.json(state, { headers: { ETag: '"page-etag"' } });
    },
  });
  return { ...f, state, recordAvailable: () => { recordFails = false; }, writes: () => f.calls.filter(({ init }) => init?.method === "PUT") };
}

test("shared pages use a checked draft revision and preserve untouched fields", async () => {
  for (const [kind, operation] of [["category", "page_publish"], ["blog", "page_push"]] as const) {
    const f = catalogWriteFixture(kind);
    const request = { operation, kind, id: 12, revision: 2 };
    const result = await (await f.run(request)).json();
    assert.equal(result.updated, true);
    assert.equal(result.facts_recorded, true);
    const [write] = f.writes();
    assert.equal(new Headers(write.init?.headers).get("If-Match"), '"page-etag"');
    assert.equal(f.state.content, "Untouched");
    const payload = JSON.parse(String(write.init?.body));
    if (operation === "page_publish") {
      assert.deepEqual(payload, { status: 1 });
      assert.equal(result.pushed_at, undefined);
      assert.equal(JSON.parse(String(pagePublications(f.calls)[0]?.init?.body)).track_seo, false);
    }
    else assert.deepEqual(payload, { pageTitle: "Shared title", metaDescription: "ğ".repeat(160), targetKeyword: "Keyword" });
    const replay = await (await f.run(request)).json();
    assert.equal(replay.updated, false);
    assert.equal(f.writes().length, 1);
    assert.equal(pagePublications(f.calls).length, operation === "page_publish" ? 1 : 0);
  }
});

test("a stale shared page or a viewer cannot write to the merchant", async () => {
  const request = { operation: "page_push", kind: "brand", id: 12, revision: 2 };
  const stale = catalogWriteFixture("brand", { revision: 3 });
  const viewer = catalogWriteFixture("brand", { role: "viewer" });
  assert.equal((await stale.run(request)).status, 409);
  assert.equal((await viewer.run(request)).status, 403);
  for (const f of [stale, viewer]) assert.equal(f.calls.some(({ url }) => url.startsWith(configuredOrigin)), false);
  const ambiguous = catalogWriteFixture("brand", { breaksReadback: true });
  const response = await ambiguous.run(request);
  assert.equal((await response.json()).error, "ideasoft_page_write_unconfirmed");
  assert.equal(ambiguous.calls.some(({ url }) => url.endsWith("/rpc/team_confirm_ideasoft_page")), false);
});

test("signed SEO and publication receipts repair the shared record without calling the merchant again", async () => {
  for (const operation of ["page_push", "page_publish"]) {
    const f = catalogWriteFixture("brand", { recordFails: true });
    const result = await (await f.run({ operation, kind: "brand", id: 12, revision: 2 })).json();
    assert.equal(result.updated, true);
    assert.equal(result.facts_recorded, false);
    assert.equal(typeof result.pushed_at, operation === "page_push" ? "string" : "undefined");
    assert.equal(typeof result.receipt, "string");
    const request = { operation: "page_receipt", receipt: result.receipt };
    const upstreamCalls = () => f.calls.filter(({ url }) => url.startsWith(configuredOrigin)).length;
    const before = upstreamCalls();
    assert.equal((await f.run(request, "another-member")).status, 409);
    f.recordAvailable();
    assert.equal((await (await f.run(request)).json()).facts_recorded, true);
    assert.equal(upstreamCalls(), before);
    if (operation === "page_publish") {
      const confirmations = pagePublications(f.calls);
      assert.equal(confirmations.length, 2);
      assert.equal(confirmations[0].init?.body, confirmations[1].init?.body);
    }
  }
});

function writeFixture(putStatus = 204, tokenRpc?: MerchantFetch) {
  const state = { id: 7, sku: "SKU-1", pageTitle: "Old Title", detail: { details: "Old description", extraDetails: "Old table" } };
  const rpc = { recordFails: false, lookupFails: false };
  const records = new Map<string, { id: number; pushed_at: string }>();
  const f = fixture({ tokenRpc, rpc: (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const prior = records.get(body.target_event_key);
    if (body.confirmed_at) {
      if (rpc.recordFails) return Response.json({}, { status: 503 });
      const row = prior ?? { id: body.confirmed_product_id, pushed_at: body.confirmed_at };
      records.set(body.target_event_key, row);
      return Response.json(row);
    }
    return rpc.lookupFails ? Response.json({}, { status: 503 }) : Response.json(prior ?? null);
  }, merchant: (url, init) => {
    if (url.includes("?")) return Response.json([{ id: 100, sku: "SKU-11" }, { id: 7, sku: " sku-1 " }]);
    if (init?.method === "PUT") return new Response(null, { status: putStatus });
    return Response.json(state, { headers: { ETag: '"current"' } });
  } });
  return { ...f, state, rpc, records, writes: () => f.calls.filter(({ init }) => init?.method === "PUT") };
}

test("product preview only reads and sends a scoped confirmation; push preserves the latest unselected detail", async () => {
  const f = writeFixture();
  const input = { sku: "SKU-1", changes: { targetKeyword: " Keyword ", detail: { extraDetails: "<table>Updated</table>" } } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  assert.equal(preview.configured, true);
  assert.equal(preview.id, 7);
  assert.equal(preview.remote.extra_details, "Old table");
  assert.equal(preview.local.targetKeyword, "Keyword");
  assert.match(preview.confirmation, /^\d{13}\.[a-f\d]{64}$/);
  assert.equal(f.writes().length, 0);
  f.state.detail.details = "Newest untouched side";
  const result = await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation });
  const saved = await result.json();
  assert.deepEqual(saved, { configured: true, id: 7, updated: true, event_recorded: true, pushed_at: saved.pushed_at });
  assert.match(saved.pushed_at, /^\d{4}-\d{2}-\d{2}T/);
  const [write] = f.writes();
  assert.equal(write.url, "https://merchant.example.com/admin-api/products/7");
  assert.equal(write.init?.redirect, "error");
  assert.equal(new Headers(write.init?.headers).get("If-Match"), '"current"');
  assert.equal(new Headers(write.init?.headers).get("Authorization"), "Bearer server-only-token");
  assert.equal(new Headers(write.init?.headers).has("apikey"), false);
  assert.deepEqual(JSON.parse(String(write.init?.body)), { targetKeyword: "Keyword", detail: { details: "Newest untouched side", extraDetails: "<table>Updated</table>" } });
});

test("a changed merchant field, selected payload, caller, or deadline invalidates the preview", async () => {
  const input = { sku: "SKU-1", changes: { pageTitle: "New Title" } };
  for (const reason of ["field", "payload", "caller", "deadline"]) {
    const f = writeFixture();
    const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
    if (reason === "field") f.state.pageTitle = "Changes after preview";
    const confirmation = reason === "deadline" ? `1000000000000.${preview.confirmation.split(".")[1]}` : preview.confirmation;
    const changes = reason === "payload" ? { pageTitle: "Unapproved Title" } : input.changes;
    const response = await f.run({ ...input, changes, operation: "product_push", confirmation }, reason === "caller" ? "another-editor" : true);
    assert.equal(response.status, 409, reason);
    assert.deepEqual(await response.json(), { error: "ideasoft_preview_stale" });
    assert.equal(f.writes().length, 0);
  }
});

test("unchanged SEO data does not produce a merchant write", async () => {
  const f = writeFixture();
  const input = { sku: "SKU-1", changes: { pageTitle: "Old Title" } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  const result = await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation });
  assert.deepEqual(await result.json(), { configured: true, id: 7, updated: false });
  assert.equal(f.writes().length, 0);
  assert.equal(f.records.size, 0);
});

test("product writes reject unknown fields, empty SEO, missing confirmation and oversized HTML", async () => {
  const inputs = [
    { changes: { price: "10" } }, { changes: { detail: { seoEnabled: "true" } } },
    { changes: { pageTitle: " " } }, { changes: {} },
    { changes: { detail: { details: "a".repeat(250001) } } },
    { changes: { detail: { details: "ğ".repeat(250000), extraDetails: "ş".repeat(250000) } } },
    { changes: { pageTitle: "Title" }, operation: "product_push" },
  ];
  for (const input of inputs) {
    const f = writeFixture();
    assert.equal((await f.run({ operation: "product_preview", sku: "SKU-1", ...input })).status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test("a long technical table below the documented limits can be previewed and pushed", async () => {
  const f = writeFixture();
  const details = "<table>" + "<tr><td>Özellik</td><td>Açıklama</td></tr>".repeat(1500) + "</table>";
  const input = { sku: "SKU-1", changes: { detail: { details } } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  assert.equal(preview.local.detail.details, details);
  assert.equal((await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation })).status, 200);
  assert.equal(f.writes().length, 1);
});

test("viewers cannot access a product write preview or submit a product write", async () => {
  const f = fixture({ role: "viewer" });
  const input = { sku: "SKU-1", changes: { pageTitle: "Title" } };
  assert.equal((await f.run({ ...input, operation: "product_preview" })).status, 403);
  const confirmation = `1999999999999.${"0".repeat(64)}`;
  assert.equal((await f.run({ ...input, operation: "product_push", confirmation })).status, 403);
  assert.equal(f.calls.length, 4);
});

test("an ambiguous match or a mismatched SKU in the merchant detail cannot be previewed", async () => {
  for (const matches of [[{ sku: "SKU-1", id: 7 }, { sku: "sku-1", id: 8 }], [{ sku: "SKU-1", id: 7 }]]) {
    const f = fixture({ merchant: (url) => Response.json(url.includes("?") ? matches : { id: 7, sku: "SKU-11" }) });
    const response = await f.run({ operation: "product_preview", sku: "SKU-1", changes: { pageTitle: "Title" } });
    assert.equal(response.status, 502);
  }
});

test("a conditional write conflict or an unconfirmed upstream update tells the client to recheck", async () => {
  const input = { sku: "SKU-1", changes: { pageTitle: "New Title" } };
  for (const [from, to, error] of [[412, 409, "ideasoft_preview_stale"], [503, 502, "ideasoft_write_unconfirmed"]] as const) {
    const f = writeFixture(from);
    const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
    const response = await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation });
    assert.equal(response.status, to);
    assert.deepEqual(await response.json(), { error });
    assert.equal(f.writes().length, 1);
    assert.equal(f.records.size, 0);
  }
});

test("preview and push cannot write or measure a SKU missing from the active workspace catalog", async () => {
  const f = fixture({ inCatalog: false });
  const input = { sku: "SKU-1", changes: { pageTitle: "Title" } };
  const preview = await f.run({ ...input, operation: "product_preview" });
  const push = await f.run({ ...input, operation: "product_push", confirmation: `1999999999999.${"0".repeat(64)}` });
  for (const response of [preview, push]) {
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "ideasoft_catalog_product_missing" });
  }
  assert.equal(f.calls.some(({ url }) => url.includes("merchant.example.com")), false);
});

test("an existing event prevents a repeated publication and preserves its timestamp", async () => {
  const f = writeFixture();
  const input = { sku: "SKU-1", changes: { pageTitle: "New title" } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  const push = { ...input, operation: "product_push", confirmation: preview.confirmation };
  const original = await (await f.run(push)).json();
  const retried = await (await f.run(push)).json();
  assert.deepEqual(retried, original);
  assert.equal(f.writes().length, 1);
  assert.equal(f.records.size, 1);
  const requests = f.calls.filter(({ url }) => url.endsWith("/rpc/team_record_ideasoft_push"));
  const body = JSON.parse(String(requests[1].init?.body));
  assert.equal(body.target_workspace, workspace);
  assert.equal(body.target_sku, "SKU-1");
  assert.equal(body.confirmed_product_id, 7);
  assert.match(body.target_event_key, /^ideasoft:[a-f\d]{64}$/);
  assert.equal(new Headers(requests[1].init?.headers).get("apikey"), "sb_secret_test-only");
  assert.equal(new Headers(requests[1].init?.headers).has("Authorization"), false);
  assert.equal(requests[1].init?.redirect, "error");
});

test("lost event write returns a signed retry receipt and repeating it never writes to IdeaSoft again", async () => {
  const f = writeFixture();
  const input = { sku: "SKU-1", changes: { pageTitle: "New title" } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  f.rpc.recordFails = true;
  const response = await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation });
  assert.equal(response.status, 200);
  const pending = await response.json();
  assert.equal(pending.updated, true);
  assert.equal(pending.event_recorded, false);
  assert.match(pending.receipt, /^[a-zA-Z0-9_-]+\.[a-f\d]{64}$/);
  const recovery = { operation: "product_push_receipt", receipt: pending.receipt };
  f.rpc.recordFails = false;
  assert.equal((await f.run(recovery, "another-editor")).status, 409);
  const tampered = `${pending.receipt.slice(0, -1)}${pending.receipt.endsWith("a") ? "b" : "a"}`;
  assert.equal((await f.run({ ...recovery, receipt: tampered })).status, 409);
  assert.equal(f.records.size, 0);
  const recorded = await (await f.run(recovery)).json();
  assert.deepEqual(await (await f.run(recovery)).json(), recorded);
  assert.deepEqual(recorded, { configured: true, id: 7, updated: true, event_recorded: true, pushed_at: pending.pushed_at });
  assert.equal(f.writes().length, 1);
  assert.equal(f.records.size, 1);
});

test("an unavailable receipt lookup blocks potentially duplicating a merchant write", async () => {
  const f = writeFixture();
  const input = { sku: "SKU-1", changes: { pageTitle: "New title" } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  f.rpc.lookupFails = true;
  const response = await f.run({ ...input, operation: "product_push", confirmation: preview.confirmation });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "ideasoft_receipt_unavailable" });
  assert.equal(f.writes().length, 0);
});

const rotate = { operation: "rotate_token", token: "replacement-token", origin: configuredOrigin, replace_valid: false };
const external = (calls: ReturnType<typeof fixture>["calls"]) => calls.filter(({ url }) => url.startsWith(`${configuredOrigin}/`));
const setters = (calls: ReturnType<typeof fixture>["calls"]) => calls.filter(({ url }) => url.endsWith("/rpc/team_set_ideasoft_token"));

test("the Vault token takes precedence over the legacy token and never leaves the service response", async () => {
  const f = fixture({ tokenRpc: () => Response.json({ token: "vault-only-token", version: 4 }) });
  const response = await f.run();
  assert.deepEqual(await response.json(), { configured: true, connected: true });
  const [get] = f.calls.filter(({ url }) => url.endsWith("/rpc/team_get_ideasoft_token"));
  assert.deepEqual(JSON.parse(String(get.init?.body)), { target_workspace: workspace, target_origin: configuredOrigin });
  assert.equal(new Headers(get.init?.headers).get("apikey"), "sb_secret_test-only");
  assert.equal(new Headers(get.init?.headers).has("Authorization"), false);
  assert.equal(new Headers(external(f.calls)[0].init?.headers).get("Authorization"), "Bearer vault-only-token");
});

test("rotation rejects non-owners, unsafe candidate input and mismatched shop origin before any merchant access", async () => {
  const editor = fixture();
  assert.deepEqual(await (await editor.run(rotate)).json(), { error: "ideasoft_rotation_owner_required" });
  assert.equal(editor.calls.length, 2);
  const owner = fixture({ role: "owner" });
  const mismatch = await owner.run({ ...rotate, origin: "https://another-shop.example.com" });
  assert.equal(mismatch.status, 409);
  assert.deepEqual(await mismatch.json(), { error: "ideasoft_rotation_origin_mismatch" });
  assert.equal(owner.calls.length, 2);
  for (const invalid of [{ token: "token\r\nAuthorization" }, { token: " " }, { token: "a".repeat(3001) }, { owner: user }, { origin: "http://merchant.example.com" }, { replace_valid: "true" }]) {
    const f = fixture({ role: "owner" });
    assert.equal((await f.run({ ...rotate, ...invalid })).status, 400);
    assert.equal(f.calls.length, 0);
  }
});

test("only a read-verified recovery token is saved with the verified caller and protected version", async () => {
  const f = fixture({ role: "owner", origin: `${configuredOrigin}/admin-api/`, tokenRpc: (url) =>
    url.endsWith("team_get_ideasoft_token") ? Response.json({ token: "vault-expired-token", version: 3 }) : Response.json({ version: 4, token: "must-not-leak" }),
  merchant: (_url, init) => new Headers(init?.headers).get("Authorization") === "Bearer vault-expired-token"
    ? Response.json({ error: "ignored" }, { status: 401 }) : Response.json([]),
  });
  const response = await f.run({ ...rotate, origin: "merchant.example.com/admin-api/" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true, connected: true, rotated: true, version: 4 });
  const requests = external(f.calls);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map(({ init }) => new Headers(init?.headers).get("Authorization")), ["Bearer vault-expired-token", "Bearer replacement-token"]);
  assert.ok(requests.every(({ url, init }) => url === `${configuredOrigin}/admin-api/products?limit=1` && init?.method === "GET" && init.redirect === "error"));
  const [save] = setters(f.calls);
  assert.deepEqual(JSON.parse(String(save.init?.body)), {
    target_workspace: workspace, target_owner: user, target_origin: configuredOrigin, new_token: "replacement-token", expected_version: 3,
  });
  assert.equal(new Headers(save.init?.headers).get("apikey"), "sb_secret_test-only");
  assert.equal(new Headers(save.init?.headers).has("Authorization"), false);
});

test("a healthy active token is retained by ordinary tests even when the local candidate is different", async () => {
  for (const token of ["replacement-token", "server-only-token"]) {
    const f = fixture({ role: "owner" });
    assert.deepEqual(await (await f.run({ ...rotate, token })).json(), { configured: true, connected: true, rotated: false });
    assert.equal(external(f.calls).length, 1);
    assert.equal(new Headers(external(f.calls)[0].init?.headers).get("Authorization"), "Bearer server-only-token");
    assert.equal(setters(f.calls).length, 0);
  }
});

test("explicit replacement validates the candidate directly and inserts when there is no Vault token", async () => {
  const f = fixture({ role: "owner", tokenRpc: (url) => url.endsWith("team_get_ideasoft_token") ? Response.json(null) : Response.json({ version: 1 }) });
  assert.deepEqual(await (await f.run({ ...rotate, replace_valid: true })).json(), { configured: true, connected: true, rotated: true, version: 1 });
  assert.equal(external(f.calls).length, 1);
  assert.equal(new Headers(external(f.calls)[0].init?.headers).get("Authorization"), "Bearer replacement-token");
  assert.equal(JSON.parse(String(setters(f.calls)[0].init?.body)).expected_version, 0);
});

test("never replaces on transient current-token failures, or writes an unverified candidate", async () => {
  for (const remoteStatus of [429, 500, 503]) {
    const f = fixture({ role: "owner", remoteStatus });
    assert.equal((await f.run(rotate)).ok, false);
    assert.equal(external(f.calls).length, 1);
    assert.equal(setters(f.calls).length, 0);
  }
  const f = fixture({ role: "owner", remoteStatus: 403, remoteBody: { private: "replacement-token" } });
  const response = await f.run({ ...rotate, replace_valid: true });
  assert.deepEqual(await response.json(), { error: "ideasoft_credentials_rejected" });
  assert.equal(setters(f.calls).length, 0);
});

test("no active or fallback token permits owner recovery and conflicts never expose credentials", async () => {
  const f = fixture({ role: "owner", fallbackToken: null, tokenRpc: (url) => url.endsWith("team_get_ideasoft_token")
    ? Response.json(null) : Response.json({ token: "replacement-token" }, { status: 409 }),
  });
  assert.deepEqual(await (await f.run()).json(), { configured: false });
  const response = await f.run(rotate);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "ideasoft_rotation_conflict" });
  assert.equal(external(f.calls).length, 1);
  assert.equal(setters(f.calls).length, 1);
});

test("an unavailable token store fails closed even when a legacy credential exists", async () => {
  for (const status of [404, 503]) {
    const f = fixture({ role: "owner", tokenRpc: () => Response.json({ token: "secret-from-error" }, { status }) });
    for (const response of [await f.run(), await f.run(rotate)]) {
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: "ideasoft_token_store_unavailable" });
    }
    assert.equal(external(f.calls).length, 0);
    assert.equal(setters(f.calls).length, 0);
  }
});

test("an already recorded push can replay without a working Vault token lookup", async () => {
  let stored: unknown = { token: "initial-vault-token", version: 1 };
  const f = writeFixture(204, () => stored ? Response.json(stored) : Response.json({}, { status: 503 }));
  const input = { sku: "SKU-1", changes: { pageTitle: "New title" } };
  const preview = await (await f.run({ ...input, operation: "product_preview" })).json();
  const push = { ...input, operation: "product_push", confirmation: preview.confirmation };
  const original = await (await f.run(push)).json();
  assert.equal(original.event_recorded, true);
  stored = null;
  assert.deepEqual(await (await f.run(push)).json(), original);
  assert.equal(f.writes().length, 1);
});

const form = (init?: RequestInit) => Object.fromEntries(new URLSearchParams(String(init?.body)));
const json = (init?: RequestInit) => JSON.parse(String(init?.body));

test("an expiring OAuth token is refreshed before the merchant call and both rotated tokens are stored", async () => {
  let current = "old-access";
  const f = fixture({
    oauth: (url, init) => {
      if (url.endsWith("team_ideasoft_oauth_claim")) return Response.json({
        status: "refresh", claim: "44444444-4444-4444-8444-444444444444", client_id: "client-1", client_secret: "secret-1", refresh_token: "refresh-1",
      });
      if (url.endsWith("/oauth/v2/token")) return Response.json({ access_token: "new-access", refresh_token: "refresh-2", expires_in: 86400, token_type: "bearer" });
      current = json(init).access_token;
      return Response.json(true);
    },
    tokenRpc: () => Response.json({ token: current, version: 2 }),
  });
  assert.deepEqual(await (await f.run()).json(), { configured: true, connected: true });
  const [claim, exchange, saved] = f.oauthCalls;
  assert.deepEqual(json(claim.init), { target_workspace: workspace, target_origin: configuredOrigin });
  assert.equal(exchange.url, `${configuredOrigin}/oauth/v2/token`);
  assert.deepEqual(form(exchange.init), { grant_type: "refresh_token", client_id: "client-1", client_secret: "secret-1", refresh_token: "refresh-1" });
  assert.equal(new Headers(exchange.init?.headers).get("Authorization"), null);
  assert.deepEqual(json(saved.init), {
    target_workspace: workspace, claim: "44444444-4444-4444-8444-444444444444",
    access_token: "new-access", new_refresh_token: "refresh-2", expires_in: 86400, rejected: false,
  });
  const merchant = f.calls.find(({ url }) => url.startsWith(configuredOrigin));
  assert.equal(new Headers(merchant?.init?.headers).get("Authorization"), "Bearer new-access");
});

test("a rejected refresh asks for re-authorization; outages and malformed replies only release the claim", async () => {
  const outcome = async (reply: () => Response | Promise<Response>) => {
    const f = fixture({ oauth: (url) => url.endsWith("team_ideasoft_oauth_claim")
      ? Response.json({ status: "refresh", claim: "44444444-4444-4444-8444-444444444444", client_id: "c", client_secret: "s", refresh_token: "r" })
      : url.endsWith("/oauth/v2/token") ? reply() : Response.json(true) });
    // Yenileme başarısız olsa da istek eldeki token ile sürer.
    assert.equal((await f.run()).status, 200);
    return json(f.oauthCalls.at(-1)?.init);
  };
  const released = { access_token: null, new_refresh_token: null, expires_in: null };
  assert.deepEqual(await outcome(() => Response.json({ error: "invalid_grant" }, { status: 400 })), {
    target_workspace: workspace, claim: "44444444-4444-4444-8444-444444444444", ...released, rejected: true });
  assert.equal((await outcome(() => Response.json({ error: "server_error" }, { status: 500 }))).rejected, false);
  assert.equal((await outcome(() => Response.json({ access_token: "a b", refresh_token: "r", expires_in: 86400 }))).rejected, false);
  assert.equal((await outcome(() => { throw new Error("network"); })).rejected, false);
});

test("fresh, absent or uninstalled OAuth adds one claim call and no token exchange; manual rotation skips it", async () => {
  for (const oauth of [() => Response.json({ status: "fresh" }), () => Response.json({ status: "reauth" }),
    () => Response.json({ code: "PGRST202" }, { status: 404 })]) {
    const f = fixture({ oauth });
    assert.equal((await f.run()).status, 200);
    assert.equal(f.oauthCalls.length, 1);
  }
  const rotation = fixture({ role: "owner", tokenRpc: (url) => url.endsWith("team_get_ideasoft_token") ? Response.json(null) : Response.json({ version: 1 }) });
  await rotation.run({ operation: "rotate_token", origin: configuredOrigin, token: "manual-token", replace_valid: true });
  assert.equal(rotation.oauthCalls.length, 0);
});

test("catalog pages return only the light product summary used for EOL matching", async () => {
  const rows = [
    { id: 7, slug: "Urun-Bir", name: "Ürün Bir", status: 1, stockAmount: 3, canonicalUrl: "https://example.com/urun-bir", price1: 99, sku: "SKU-1" },
    { id: 8, slug: "urun-iki", name: "Ürün İki", status: 0 },
  ];
  const f = fixture({ remoteBody: rows });
  const result = await (await f.run({ operation: "catalog", page: 3 })).json();
  assert.deepEqual(result, { configured: true, has_more: false, items: [
    { id: 7, slug: "urun-bir", name: "Ürün Bir", status: 1, stock: 3, canonical: "https://example.com/urun-bir" },
    { id: 8, slug: "urun-iki", name: "Ürün İki", status: 0, stock: 0, canonical: "" },
  ] });
  assert.equal(f.calls.at(-1)?.url, `${configuredOrigin}/admin-api/products?limit=100&page=3`);
  const full = fixture({ remoteBody: Array.from({ length: 100 }, (_, index) => ({ id: index + 1, slug: `p-${index}`, name: "P" })) });
  assert.equal((await (await full.run({ operation: "catalog", page: 1 })).json()).has_more, true);
  for (const body of [{ operation: "catalog" }, { operation: "catalog", page: 0 }, { operation: "catalog", page: 2001 },
    { operation: "catalog", page: 1, kind: "blog" }]) {
    assert.equal((await fixture().run(body)).status, 400);
  }
  assert.equal((await fixture({ role: "viewer" }).run({ operation: "catalog", page: 1 })).status, 403);
});

function salesFixture(remote: unknown, options: { role?: string; ingestStatus?: number; cart?: (id: string) => Response; extra?: (url: string) => Response } = {}) {
  const ingests: { target_workspace: string; source: string; payload: Record<string, unknown>[] }[] = [];
  const merchantUrls: string[] = [];
  const f = fixture({
    role: options.role,
    merchant: (url, init) => {
      if (url.endsWith("/rpc/team_ingest_sales")) {
        ingests.push(JSON.parse(String(init?.body)));
        return Response.json(1, { status: options.ingestStatus ?? 200 });
      }
      merchantUrls.push(url);
      const cart = /\/admin-api\/carts\/(\d+)$/.exec(url);
      if (cart) return options.cart ? options.cart(cart[1]) : Response.json({ error: "not found" }, { status: 404 });
      if (/\/admin-api\/(pre_order_infos\/|member_addresses\?)/.test(url)) return options.extra ? options.extra(url) : Response.json({}, { status: 404 });
      return Response.json(remote);
    },
  });
  return { ...f, ingests, merchantUrls };
}

test("sales sync stores orders with their lines and never returns customer data to the desktop", async () => {
  const f = salesFixture([{
    id: 41, transactionId: "TX-41", status: "approved", paymentStatus: "success", paymentTypeName: "Havale",
    currency: "TL", currencyRates: '{"USD":[40.1,40.2]}', amount: 1000, taxAmount: 200, couponDiscount: 50,
    generalAmount: 1150, finalAmount: 1150, customerFirstname: " Ayşe ", customerSurname: "Kaya",
    customerEmail: "Ayse@Example.com", customerPhone: "+90 555", member: { id: 9 }, memberGroupName: "Bayi",
    billingAddress: { firstname: "Örnek", surname: "A.Ş.", taxNo: "1234567890", taxOffice: "Kadıköy", location: { name: "İstanbul" } },
    createdAt: "2026-12-20 10:00:00", updatedAt: "2026-12-21T09:30:00+03:00", orderItemCount: 1,
    orderItems: [{ id: 5, productSku: "SKU-1", productName: "Ürün", productQuantity: 2, productPrice: 500, productCurrency: "TL", productTax: 20, productDiscount: 0 }],
  }, { id: 41, transactionId: "TX-41-son", orderItems: [{ id: 5 }], orderItemCount: 1 }, { id: 0 }]);
  const response = await f.run({ operation: "sales_sync", source: "orders", page: 2, since: "2026-12-01" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true, has_more: false, received: 3, written: 1, without_items: 1 });
  assert.deepEqual(f.merchantUrls, [`${configuredOrigin}/admin-api/orders?limit=100&page=2&sort=id&startUpdatedAt=2026-12-01`]);
  assert.equal(f.ingests.length, 1);
  assert.equal(f.ingests[0].target_workspace, workspace);
  assert.equal(f.ingests[0].source, "orders");
  // Aynı sipariş iki kez geldi: sonuncusu yazılır, kalemsiz özet eldeki kalemleri silmez.
  assert.equal(f.ingests[0].payload[0].transaction_id, "TX-41-son");
  assert.equal(f.ingests[0].payload[0].items, null);
});

test("sales sync stores the buying price of sold products, reading product cards only when the line lacks it", async () => {
  const costs: { target_workspace: string; payload: Record<string, unknown>[] }[] = [];
  const urls: string[] = [];
  const f = fixture({ merchant: (url, init) => {
    if (url.endsWith("/rpc/team_ingest_sales")) return Response.json(1);
    if (url.endsWith("/rpc/team_record_order_costs")) { costs.push(JSON.parse(String(init?.body))); return Response.json(2); }
    urls.push(url);
    if (url.includes("/admin-api/products?")) return Response.json([
      { id: 72, sku: "SKU-2", buyingPrice: 298.45, price1: 422, currency: { id: 2, abbr: "usd" } },
      { id: 73, sku: "SKU-3", buyingPrice: 0, price1: 10, currency: { id: 1, abbr: "TL" } },
    ]);
    return Response.json([{ id: 41, status: "approved", orderItems: [
      { id: 5, productSku: "SKU-1", productName: "A", productQuantity: 1, productPrice: 45000, productCurrency: "TL",
        product: { id: 71, buyingPrice: 679.25, price1: 45000, currency: { id: 1 } } },
      { id: 6, productSku: "SKU-2", productName: "B", productQuantity: 1, productPrice: 422, productCurrency: "USD", product: { id: 72 } },
      { id: 7, productSku: "SKU-3", productName: "C", productQuantity: 1, productPrice: 10, productCurrency: "TL", product: { id: 73 } },
      { id: 8, productSku: "SKU-4", productName: "D", productQuantity: 1, productPrice: 10, productCurrency: "TL" },
    ] }]);
  } });
  assert.equal((await f.run({ operation: "sales_sync", source: "orders", page: 1 })).status, 200);
  // Yalnızca alış fiyatı kalemde gelmeyen ürünler, tek istekte okunur.
  assert.deepEqual(urls, [`${configuredOrigin}/admin-api/orders?limit=100&page=1&sort=id`, `${configuredOrigin}/admin-api/products?ids=72%2C73&limit=100`]);
  assert.equal(costs.length, 1);
  assert.equal(costs[0].target_workspace, workspace);
  // Alış fiyatı girilmemiş (0) ve ürünü bilinmeyen kalem yazılmaz.
  assert.deepEqual(costs[0].payload, [
    { order_id: 41, sku: "SKU-1", product_id: 71, buying_price: 679.25, buying_currency: "", list_price: 45000 },
    { order_id: 41, sku: "SKU-2", product_id: 72, buying_price: 298.45, buying_currency: "USD", list_price: 422 },
  ]);
});

test("sales sync normalizes one order", async () => {
  const f = salesFixture([{
    id: 41, status: "approved", currency: "TL", currencyRates: '{"USD":[40.1,40.2]}', amount: "1000.50",
    customerFirstname: " Ayşe ", customerSurname: "Kaya", customerEmail: "Ayse@Example.com", member: { id: 9 },
    billingAddress: { firstname: "Örnek", surname: "A.Ş.", taxNo: "1234567890", location: { name: "İstanbul" }, country: { id: 1, name: "Türkiye" } },
    createdAt: "2026-12-20 10:00:00", updatedAt: "2026-12-21T09:30:00+03:00",
    orderItems: [{ id: 5, productSku: "SKU-1", productName: "Ürün", productQuantity: 2, productPrice: 500, productTax: 20 }],
  }]);
  assert.equal((await f.run({ operation: "sales_sync", source: "orders", page: 1 })).status, 200);
  assert.deepEqual(f.merchantUrls, [`${configuredOrigin}/admin-api/orders?limit=100&page=1&sort=id`]);
  const order = f.ingests[0].payload[0];
  assert.equal(order.remote_id, 41);
  assert.equal(order.amount, 1000.5);
  assert.equal(order.customer_name, "Ayşe Kaya");
  assert.deepEqual([order.customer_first_name, order.customer_last_name, order.billing_country], ["Ayşe", "Kaya", "TR"]);
  assert.equal(order.customer_email, "ayse@example.com");
  assert.equal(order.member_id, 9);
  assert.equal(order.billing_name, "Örnek A.Ş.");
  assert.equal(order.billing_tax_no, "1234567890");
  assert.equal(order.billing_city, "İstanbul");
  assert.deepEqual(order.currency_rates, { USD: [40.1, 40.2] });
  // Saat dilimi yoksa Türkiye saati kabul edilir.
  assert.equal(order.ordered_at, "2026-12-20T07:00:00.000Z");
  assert.equal(order.remote_updated_at, "2026-12-21T06:30:00.000Z");
  assert.equal(order.item_count, 1);
  assert.deepEqual(order.items, [{ remote_id: 5, sku: "SKU-1", name: "Ürün", qty: 2, unit_price: 500, currency: "", tax_rate: 20, discount: null }]);
});

test("sales sync stores abandoned orders and carts by session", async () => {
  const orders = salesFixture([
    { sessionId: "abc", mailStatus: 1, customerFirstname: "Ali", customerSurname: "Demir", customerEmail: "ALI@example.com", priceWithTax: 480.5, cart: { id: 3 }, createdAt: "2026-12-22 08:00:00" },
    { sessionId: "" },
  ]);
  assert.deepEqual(await (await orders.run({ operation: "sales_sync", source: "abandoned_orders", page: 1 })).json(),
    { configured: true, has_more: false, received: 2, written: 1, without_items: 1, cart_item_keys: [] });
  // Sepet okunamazsa kayıt yine yazılır, yalnızca içeriği boş kalır.
  assert.deepEqual(orders.merchantUrls, [`${configuredOrigin}/admin-api/abandoned_orders?limit=20&page=1`, `${configuredOrigin}/admin-api/carts/3`]);
  assert.deepEqual(orders.ingests[0].payload, [{
    session_id: "abc", customer_name: "Ali Demir", customer_email: "ali@example.com", customer_phone: "", member_id: null, amount: 480.5,
    cart_id: 3, items: [], mail_sent: true, started_at: "2026-12-22T05:00:00.000Z", remote_updated_at: null,
  }]);

  // Liste yanıtında sepet yalnızca kimliğiyle gelir; içerik ve üye bilgisi sepetin kendisinden okunur.
  const carts = salesFixture([
    { sessionId: "s1", mailStatus: 0, member: { id: 4 }, priceWithTax: 90, cart: { id: 8 } },
    { sessionId: "s2", mailStatus: 0, member: { id: 5 }, priceWithTax: 10, cart: { id: 9 } },
    { sessionId: "s3", mailStatus: 0, priceWithTax: 10, cart: { id: 10 } },
  ], { cart: (id) => id === "8" ? Response.json({ id: 8, member: { id: 4, firstname: "Ece", surname: "Ak", email: "ECE@example.com", phoneNumber: "0216 000", mobilePhoneNumber: "+90 (532) 111 22 33" },
    items: [{ id: 1, quantity: 2, product: { sku: "SKU-9", fullName: "Kablo 2 m", name: "Kablo" } }, { id: 2, productSku: "SKU-7", productName: "Adaptör", productQuantity: 1 }] })
    : Response.json({}, { status: 429 }) });
  const reply = await carts.run({ operation: "sales_sync", source: "abandoned_carts", page: 1 });
  assert.deepEqual(await reply.json(), { configured: true, has_more: false, received: 3, written: 3, without_items: 2, cart_item_keys: ["id", "quantity", "product"] });
  // Hız sınırına takılınca kalan sepetler okunmaz.
  assert.deepEqual(carts.merchantUrls.slice(1), [`${configuredOrigin}/admin-api/carts/8`, `${configuredOrigin}/admin-api/carts/9`]);
  assert.equal(carts.ingests[0].source, "abandoned_carts");
  assert.equal(carts.ingests[0].payload[0].customer_name, "Ece Ak");
  assert.equal(carts.ingests[0].payload[0].customer_email, "ece@example.com");
  assert.equal(carts.ingests[0].payload[0].customer_phone, "+90 (532) 111 22 33");
  assert.deepEqual(carts.ingests[0].payload[0].items, [{ sku: "SKU-9", name: "Kablo 2 m", qty: 2 }, { sku: "SKU-7", name: "Adaptör", qty: 1 }]);
  assert.deepEqual(carts.ingests[0].payload[1].items, []);
});

test("sales sync rejects bad requests, viewers and a failed store write", async () => {
  for (const body of [
    { source: "members", page: 1 }, { source: "orders", page: 0 }, { source: "orders", page: 501 },
    { source: "orders", page: 1, since: "2026-1-1" }, { source: "orders", page: 1, sku: "x" }, { source: "orders" },
  ]) {
    const f = salesFixture([]);
    assert.equal((await f.run({ operation: "sales_sync", ...body })).status, 400);
    assert.equal(f.merchantUrls.length, 0);
  }
  const viewer = salesFixture([{ id: 1 }], { role: "viewer" });
  assert.equal((await viewer.run({ operation: "sales_sync", source: "orders", page: 1 })).status, 403);
  assert.equal(viewer.ingests.length, 0);
  const failed = salesFixture([{ id: 1, orderItems: [], orderItemCount: 0 }], { ingestStatus: 500 });
  const response = await failed.run({ operation: "sales_sync", source: "orders", page: 1 });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "sales_store_unavailable" });
  const empty = salesFixture([]);
  assert.deepEqual(await (await empty.run({ operation: "sales_sync", source: "orders", page: 1 })).json(),
    { configured: true, has_more: false, received: 0, written: 0, without_items: 0 });
  assert.equal(empty.ingests.length, 0);
});

test("abandoned records get a phone from the checkout address, else from the member's saved addresses", async () => {
  const f = salesFixture([
    { sessionId: "p1", customerFirstname: "Ali", customerSurname: "Demir", priceWithTax: 100, cart: { id: 1 }, preOrderInfo: { id: 7 } },
    { sessionId: "p2", priceWithTax: 100, cart: { id: 2 }, member: { id: 9 } },
    { sessionId: "p3", priceWithTax: 100, cart: { id: 3 }, member: { id: 10 }, preOrderInfo: { id: 8, billingPhoneNumber: "0212 555 00 00" } },
  ], {
    cart: (id) => Response.json({ id: Number(id), items: [], member: id === "2" ? { id: 9, firstname: "Ece", surname: "Ak", mobilePhoneNumber: "" } : undefined }),
    extra: (url) => url.includes("/pre_order_infos/7") ? Response.json({ id: 7, shippingPhoneNumber: "0312 111 22 33", shippingMobilePhoneNumber: "+90 (532) 000 11 22" })
      : url.includes("member_addresses?limit=5&member=9") ? Response.json([{ id: 1, phoneNumber: "-" }, { id: 2, mobilePhoneNumber: "0533 444 55 66" }])
      : Response.json({}, { status: 404 }),
  });
  assert.equal((await f.run({ operation: "sales_sync", source: "abandoned_orders", page: 1 })).status, 200);
  assert.deepEqual(f.ingests[0].payload.map((row) => row.customer_phone), ["+90 (532) 000 11 22", "0533 444 55 66", "0212 555 00 00"]);
  // Telefonu liste yanıtında gelen kayıt için ek okuma yapılmaz.
  assert.deepEqual(f.merchantUrls.slice(1).map((url) => url.replace(`${configuredOrigin}/admin-api/`, "")),
    ["carts/1", "pre_order_infos/7", "carts/2", "member_addresses?limit=5&member=9", "carts/3"]);
});

test("coupons lists only used coupon codes and coupon_orders asks per code", async () => {
  const list = salesFixture([{ id: 3, code: " T-2026-AB12 ", currentUsage: 2 }, { id: 2, code: "YENI10", currentUsage: 0 }, { id: 1, code: "abc" }, { id: 4, code: "BILINMEYEN" }]);
  assert.deepEqual(await (await list.run({ operation: "coupons", page: 1 })).json(),
    { configured: true, has_more: false, coupons: [{ code: "T-2026-AB12", usage: 2 }, { code: "BILINMEYEN", usage: null }] });
  assert.deepEqual(list.merchantUrls, [`${configuredOrigin}/admin-api/coupons?limit=100&page=1&sort=-id`]);

  const orders = salesFixture([{ id: 41 }, { id: 42 }, { id: 0 }]);
  assert.deepEqual(await (await orders.run({ operation: "coupon_orders", codes: ["T-2026-AB12", "K&D 1"] })).json(), { error: "invalid_request" });
  assert.deepEqual(await (await orders.run({ operation: "coupon_orders", codes: ["T-2026-AB12", "KOD&1"] })).json(),
    { configured: true, matches: [{ code: "T-2026-AB12", orders: [41, 42], full: false }, { code: "KOD&1", orders: [41, 42], full: false }] });
  assert.deepEqual(orders.merchantUrls, [
    `${configuredOrigin}/admin-api/orders?limit=20&couponCode=T-2026-AB12`, `${configuredOrigin}/admin-api/orders?limit=20&couponCode=KOD%261`,
  ]);
  for (const codes of [[], ["abc"], "T-2026-AB12", Array(11).fill("KUPON1")]) {
    assert.equal((await salesFixture([]).run({ operation: "coupon_orders", codes })).status, 400);
  }
  assert.equal((await salesFixture([], { role: "viewer" }).run({ operation: "coupon_orders", codes: ["KUPON1"] })).status, 403);
});

const syncToken = "sales-sync-token-0123456789abcdef0123";
function collectorFixture(options: { orders?: unknown[]; pendingCoupons?: boolean; coupons?: unknown[]; couponOrders?: unknown[]; ingestStatus?: number } = {}) {
  const merchantUrls: string[] = [], rpcs: { name: string; body: Record<string, unknown> }[] = [];
  const env = (key: string) => ({
    SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test-only"}',
    TEAM_SALES_SYNC_TOKEN: syncToken, TEAM_SALES_SYNC_WORKSPACE: workspace,
    [`TEAM_IDEASOFT_${workspace.replaceAll("-", "_")}`]: JSON.stringify({ origin: configuredOrigin, token: "server-only-token" }),
  })[key];
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    const rpc = /\/rest\/v1\/rpc\/(\w+)$/.exec(url)?.[1];
    if (rpc) {
      if (rpc.startsWith("team_ideasoft_oauth_")) return Response.json({ status: "none" });
      if (rpc === "team_get_ideasoft_token") return Response.json(null);
      rpcs.push({ name: rpc, body: JSON.parse(String(init?.body)) });
      if (rpc === "team_ingest_sales") return Response.json(1, { status: options.ingestStatus ?? 200 });
      if (rpc === "team_coupon_quotes") return Response.json([{ code: "T-2026-AB12", quote: "44444444-4444-4444-8444-444444444444" }]);
      if (rpc === "team_apply_coupon_matches") return Response.json(1);
      if (rpc === "team_apply_order_contacts") return Response.json(2);
      return Response.json(null, { status: 404 });
    }
    if (url.includes("/rest/v1/team_orders?select=remote_updated_at")) return Response.json([{ remote_updated_at: "2026-12-28T10:00:00+00:00" }]);
    if (url.includes("/rest/v1/team_orders?select=remote_id")) return Response.json(options.pendingCoupons ? [{ remote_id: 41 }] : []);
    merchantUrls.push(url.replace(`${configuredOrigin}/admin-api/`, ""));
    if (url.includes("/admin-api/coupons?")) return Response.json(options.coupons ?? []);
    if (url.includes("couponCode=")) return Response.json(options.couponOrders ?? []);
    if (url.includes("/admin-api/orders?")) return Response.json(options.orders ?? []);
    return Response.json([]);
  };
  const run = (token: string | null = syncToken, body: unknown = { mode: "collect_sales" }) => handleSalesCollector(new Request("https://function.example.com", {
    method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
  }), env, request, () => Date.parse("2026-12-29T12:00:00Z"));
  return { run, merchantUrls, rpcs };
}

test("the sales collector needs its own token and a fixed request", async () => {
  for (const token of [null, "short", `${syncToken}x`, syncToken.replace("0", "1")]) {
    const f = collectorFixture();
    assert.equal((await f.run(token)).status, 401);
    assert.equal(f.merchantUrls.length, 0);
  }
  assert.equal((await collectorFixture().run(syncToken, { mode: "collect_sales", workspace })).status, 400);
  assert.equal((await collectorFixture().run(syncToken, { mode: "other" })).status, 400);
});

test("the sales collector syncs changes since the last order, matches coupons and completes contact cards", async () => {
  const f = collectorFixture({
    orders: [{ id: 41, status: "approved", orderItems: [], orderItemCount: 0, billingAddress: { address: "Atatürk Cd. 5", subLocation: { name: "Çankaya" }, zipCode: "06680" } }],
    pendingCoupons: true, coupons: [{ code: "T-2026-AB12", currentUsage: 1 }, { code: "YENI", currentUsage: 0 }], couponOrders: [{ id: 41 }],
  });
  const response = await f.run();
  assert.deepEqual(await response.json(), { orders: 1, abandoned: 0, coupons: 1, contacts: 2, partial: false });
  assert.deepEqual(f.merchantUrls, [
    "orders?limit=100&page=1&sort=id&startUpdatedAt=2026-12-27",
    "abandoned_orders?limit=20&page=1&startUpdatedAt=2026-12-22", "abandoned_carts?limit=20&page=1&startUpdatedAt=2026-12-22",
    "coupons?limit=100&page=1&sort=-id", "orders?limit=20&couponCode=T-2026-AB12",
  ]);
  assert.deepEqual(f.rpcs.map((call) => call.name), ["team_ingest_sales", "team_coupon_quotes", "team_apply_coupon_matches", "team_apply_order_contacts"]);
  const order = (f.rpcs[0].body.payload as Record<string, unknown>[])[0];
  assert.deepEqual([order.billing_address, order.billing_zip, order.shipping_address], ["Atatürk Cd. 5, Çankaya", "06680", ""]);
  assert.deepEqual(f.rpcs[1].body, { target_workspace: workspace, codes: ["T-2026-AB12"] });
  assert.deepEqual(f.rpcs[2].body, { target_workspace: workspace, matches: [{ quote: "44444444-4444-4444-8444-444444444444", orders: [41] }] });
});

test("the sales collector skips coupon lookups when nothing waits and stops on a failed write", async () => {
  const quiet = collectorFixture();
  assert.deepEqual(await (await quiet.run()).json(), { orders: 0, abandoned: 0, coupons: 0, contacts: 2, partial: false });
  assert.equal(quiet.merchantUrls.some((url) => url.startsWith("coupons")), false);
  assert.deepEqual(quiet.rpcs.map((call) => call.name), ["team_apply_order_contacts"]);
  const failed = collectorFixture({ orders: [{ id: 1, orderItems: [], orderItemCount: 0 }], ingestStatus: 500 });
  assert.equal((await failed.run()).status, 503);
  assert.equal(failed.rpcs.some((call) => call.name === "team_apply_order_contacts"), false);
});
