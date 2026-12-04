import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createPinia } from "pinia";
import { createServer } from "vite";

const project = "https://local-meta.example.test";
const workspace = "10000000-0000-4000-8000-000000000001";
const user = "20000000-0000-4000-8000-000000000001";
const sku = "PRODUCT/1";
const otherSku = "PRODUCT/2";
const seoScope = JSON.stringify([project, user, workspace, "product-seo"]);
const catalogScope = JSON.stringify([project, user, workspace, "catalog"]);
const draftKey = `product-meta-draft:${sku}`;
const generated = {
  draft_title: "Yeni ürün başlığı",
  draft_descriptions: "Cihazda incelenen Gemini açıklaması.",
  draft_keywords: "ürün, seçenek",
  draft_search_keywords: "ürün seçeneği",
  target_keyword: "ürün",
  meta_model: "gemini-test",
};
const generatedDetails = {
  draft_details: "<p>Ürün açıklaması.</p>",
  details_model: "gemini-test",
  details_history_json: [],
};
const generatedGroups = [{ group: "Genel", rows: [{ label: "Renk", value: "Mavi" }] }];
let vite, connection, useStore, productStoreStamp;

before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null }, logLevel: "silent",
  });
  connection = await vite.ssrLoadModule("/src/teamConnection.ts");
  ({ useStore } = await vite.ssrLoadModule("/src/store.ts"));
  ({ productStoreStamp } = await vite.ssrLoadModule("/src/productIdeasoftProof.ts"));
});
after(async () => { await vite?.close(); });

function fixture(t, { failLocalWrite = false, fetchResponse, feedFingerprint } = {}) {
  const cache = new Map([["can-edit", true]]);
  const products = [
    { sku, name: "İlk ürün", facts: { quantity: 3 } },
    { sku: otherSku, name: "Diğer ürün", facts: { quantity: 4 } },
  ];
  const operations = [];
  const promotions = [];
  const generationRequests = [];
  const network = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const client = createClient(project, "test-project-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      async fetch(input, init) {
        network.push(String(input));
        if (fetchResponse) return fetchResponse(new Request(input, init));
        return Response.json({ message: "Supabase unavailable" }, { status: 503 });
      },
    },
  });

  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    setTimeout, clearTimeout,
    __TAURI_INTERNALS__: {
      async invoke(command, args) {
        switch (command) {
          case "team_cache": {
            const { scope, request } = args;
            if (request.action === "read" && request.key === "catalog") {
              assert.equal(scope, catalogScope);
              return structuredClone({ revision: 2, products });
            }
            assert.equal(scope, seoScope);
            switch (request.action) {
              case "read": return structuredClone(cache.get(request.key) ?? null);
              case "write": cache.set(request.key, structuredClone(request.data)); return null;
              case "contacts": return [];
              case "pending": return structuredClone(operations);
              case "queue": {
                const { id, contact, payload } = structuredClone(request);
                operations.push({ id, contact, payload, conflict: null });
                return true;
              }
              case "replace_local_seo_draft": {
                assert.equal(request.target, sku);
                if (failLocalWrite) throw new Error("SQLite test write failed");
                const key = `${request.part}-draft:${request.target}`;
                assert.deepEqual(request.expected, cache.get(key) ?? null);
                if (request.draft === null) cache.delete(key);
                else cache.set(key, structuredClone(request.draft));
                return true;
              }
              case "promote_local_seo_draft": {
                assert.equal(request.target, sku);
                const key = `${request.part}-draft:${request.target}`;
                assert.deepEqual(request.draft, cache.get(key));
                const { id, contact, payload } = structuredClone(request);
                promotions.push({ id, contact, payload });
                operations.push({ id, contact, payload, conflict: null });
                cache.delete(key);
                return true;
              }
              default: assert.fail(`Unexpected cache action ${request.action}`);
            }
            break;
          }
          case "generate_shared_product_meta":
            generationRequests.push(structuredClone(args));
            return structuredClone(generated);
          case "generate_shared_details":
            generationRequests.push(JSON.parse(JSON.stringify(args)));
            return structuredClone(generatedDetails);
          case "structure_shared_tech_specs":
            generationRequests.push(structuredClone(args));
            return structuredClone({
              result: { groups: generatedGroups, dropped: [] },
              changes: { tech_model: "gemini-test", tech_specs_json: generatedGroups },
            });
          case "get_team_product": {
            const record = args.seoRecords[0];
            const hasFeed = feedFingerprint && args.product.sku === sku;
            const changed = hasFeed && record?.draft.reviewed_fp !== feedFingerprint;
            return {
              sku: args.product.sku, name: args.product.name, title: "Katalog başlığı", descriptions: "Katalog açıklaması",
              brand: null, category: null, main_category: null, meta_status: "pending",
              details_status: "pending", tech_status: "pending", seo_revision: record?.revision ?? null,
              image_count: 3, gallery: ["https://fixture.test/1", "https://fixture.test/2", "https://fixture.test/3"],
              tech_specs: record?.draft.tech_specs_json ?? null,
              ...record?.draft,
              ...(hasFeed && {
                details: "<p>Güncel feed açıklaması</p>",
                feed_fingerprint: feedFingerprint,
                feed_changed: changed ? "açıklama" : null,
                feed_diff: changed ? { has_snapshot: true, changed_fields: ["açıklama"] } : null,
              }),
            };
          }
          case "list_team_products": return structuredClone(args.products);
          case "ideasoft_shared_payload":
            if (args.parts.includes("keyword")) return { targetKeyword: args.content.target_keyword };
            assert.deepEqual(args.parts, ["details"]);
            return { detail: { details: args.content.details_html } };
          default: assert.fail(`Unexpected command ${command}`);
        }
      },
    },
  } });

  connection.teamProject.value = project;
  connection.teamWorkspace.value = workspace;
  connection.teamSession.value = { user: { id: user } };
  connection.teamClient.value = client;
  connection.teamReachable.value = false;

  t.after(() => {
    connection.teamReachable.value = null;
    connection.teamClient.value = null;
    connection.teamSession.value = null;
    connection.teamWorkspace.value = "";
    connection.teamProject.value = "";
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });
  return { cache, operations, promotions, generationRequests, network };
}

function verifyCardInCache(cache, detail, part) {
  cache.set(`ideasoft-verified:${part}:${detail.sku}`, productStoreStamp(detail, part));
}

test("records a shared feed review offline without changing the SEO or local generation draft", async (t) => {
  const fingerprint = "0123456789abcdef";
  const { cache, operations, network } = fixture(t, { feedFingerprint: fingerprint });
  const shared = { draft_title: "Ortak SEO başlığı", details_status: "done", reviewed_fp: "0000000000000000" };
  cache.set(`contact:${sku}`, { id: sku, sku, revision: 1, draft: shared });
  const store = useStore(createPinia());
  await store.select(sku);
  await store.generateMeta();
  assert.equal(store.detail.feed_changed, "açıklama");

  await store.dismissFeedChange();
  assert.equal(operations.length, 1);
  assert.equal(operations[0].payload.expected_revision, 1);
  assert.equal(operations[0].payload.target_sku, sku);
  assert.deepEqual(operations[0].payload.changes, {
    reviewed_fp: fingerprint,
    reviewed_facts_json: {
      name: "İlk ürün", brand: "", category: "", main_category: "", details: "<p>Güncel feed açıklaması</p>",
      images: ["https://fixture.test/1", "https://fixture.test/2", "https://fixture.test/3"],
    },
  });
  assert.equal(operations[0].contact.draft.draft_title, shared.draft_title);
  assert.equal(operations[0].contact.draft.details_status, "done");
  assert.equal(store.detail.feed_changed, null);
  assert.equal(store.detail.feed_diff, null);
  assert.equal(store.detail.local_meta_draft, true);
  assert.deepEqual(network, []);

  await store.select(sku);
  assert.equal(store.detail.feed_changed, null);
  assert.equal(store.detail.draft_title, generated.draft_title);
});

test("keeps generated and edited meta on the device until a single completed draft enters the scoped outbox", async (t) => {
  const { cache, operations, promotions, generationRequests, network } = fixture(t);
  const store = useStore(createPinia());
  await store.select(sku);
  assert.equal(store.detail.seo_revision, null);

  connection.teamReachable.value = true;
  await store.generateMeta();
  connection.teamReachable.value = false;
  assert.equal(generationRequests.length, 1);
  assert.equal(generationRequests[0].session, null);
  assert.equal(generationRequests[0].product.name, "İlk ürün");
  assert.equal(store.detail.draft_title, generated.draft_title);
  assert.equal(store.detail.local_meta_draft, true);
  assert.equal(store.detail.seo_revision, null);
  assert.equal(store.detail.meta_status, "pending");
  assert.equal(cache.has(draftKey), true);
  assert.deepEqual(operations, []);
  assert.deepEqual(network, []);

  const reopened = useStore(createPinia());
  await reopened.select(otherSku);
  assert.equal(reopened.detail.sku, otherSku);
  assert.notEqual(reopened.detail.draft_title, generated.draft_title);
  await reopened.select(sku);
  assert.equal(reopened.detail.local_meta_draft, true);
  assert.equal(reopened.detail.draft_title, generated.draft_title);
  assert.equal(reopened.detail.seo_revision, null);

  const draft_title = "Düzenlenen ürün başlığı";
  reopened.scheduleProductMetaEdits(reopened.detail, { draft_title });
  assert.equal(await reopened.flushProductMetaEdits(reopened.detail), true);
  assert.deepEqual(operations, []);
  await reopened.toggleMetaDone();
  assert.deepEqual(promotions, []);
  verifyCardInCache(cache, reopened.detail, "meta");
  await reopened.select(sku);
  assert.equal(reopened.detail.draft_title, draft_title);

  await Promise.all([reopened.toggleMetaDone(), reopened.toggleMetaDone()]);
  assert.equal(promotions.length, 1);
  assert.equal(operations.length, 1);
  const { id, contact, payload } = promotions[0];
  assert.equal(payload.operation_id, id);
  assert.equal(payload.target_workspace, workspace);
  assert.equal(payload.target_sku, sku);
  assert.equal(payload.expected_revision, null);
  assert.deepEqual(payload.changes, { ...generated, draft_title, meta_status: "done" });
  assert.equal(contact.revision, 1);
  assert.deepEqual(contact.draft, payload.changes);
  assert.equal(cache.has(draftKey), false);
  assert.deepEqual(network, []);

  await reopened.select(sku);
  assert.notEqual(reopened.detail.local_meta_draft, true);
  assert.equal(reopened.detail.meta_status, "done");
  assert.equal(reopened.detail.draft_title, draft_title);
  await new Promise(setImmediate);
});

test("retains independent description and technical drafts until each is completed", async (t) => {
  const { cache, promotions, generationRequests, network } = fixture(t);
  const store = useStore(createPinia());
  await store.select(sku);
  await store.generateDetails();
  await store.structureTech("Renk: Mavi");
  assert.equal(generationRequests.length, 2);
  assert.ok(generationRequests.every((request) => request.session === null));
  assert.equal(generationRequests[1].draft.tech_source_text, "Renk: Mavi");
  assert.equal(store.detail.local_details_draft, true);
  assert.equal(store.detail.local_tech_draft, true);
  assert.deepEqual(promotions, []);
  assert.deepEqual(network, []);

  const reopened = useStore(createPinia());
  await reopened.select(sku);
  assert.equal(reopened.detail.draft_details, generatedDetails.draft_details);
  assert.deepEqual(reopened.detail.tech_specs, generatedGroups);
  assert.equal(reopened.detail.seo_revision, null);
  await reopened.toggleDetailsDone();
  assert.deepEqual(promotions, []);
  verifyCardInCache(cache, reopened.detail, "details");
  verifyCardInCache(cache, reopened.detail, "tech");
  await reopened.select(sku);
  await reopened.toggleDetailsDone();
  assert.deepEqual(promotions[0].payload.changes, { ...generatedDetails, details_status: "done" });
  assert.equal(cache.has(`product-tech-draft:${sku}`), true);
  assert.equal(cache.has(`product-details-draft:${sku}`), false);
  await reopened.toggleTechDone();
  assert.equal(promotions[1].payload.expected_revision, 1);
  assert.deepEqual(promotions[1].payload.changes, {
    tech_specs_json: generatedGroups, tech_model: "gemini-test", tech_source_text: "Renk: Mavi", tech_status: "done",
  });
  assert.equal(cache.has(`product-tech-draft:${sku}`), false);
  assert.deepEqual(network, []);
  await new Promise(setImmediate);
});

test("keeps the device draft when the shared meta changed since generation", async (t) => {
  const { cache, operations, promotions, network } = fixture(t);
  const store = useStore(createPinia());
  const sharedKey = `contact:${sku}`;
  cache.set(sharedKey, { id: sku, sku, revision: 2, draft: { draft_title: "Ortak başlık" } });

  await store.select(sku);
  await store.generateMeta();
  const staged = structuredClone(cache.get(draftKey));
  assert.ok(staged);
  assert.equal(store.detail.draft_title, generated.draft_title);
  verifyCardInCache(cache, store.detail, "meta");

  cache.set(sharedKey, { id: sku, sku, revision: 3, draft: { draft_title: "Başka cihazın başlığı" } });
  await store.select(sku);
  await store.toggleMetaDone();

  assert.equal(store.detail.seo_revision, 3);
  assert.equal(store.detail.meta_status, "pending");
  assert.equal(store.detail.draft_title, generated.draft_title);
  assert.deepEqual(cache.get(draftKey), staged);
  assert.deepEqual(promotions, []);
  assert.deepEqual(operations, []);
  assert.deepEqual(network, []);
  assert.match(store.toasts.at(-1).text, /Ortak meta .* değişti/);
});

test("opens a local draft preview, requires IdeaSoft readback, then completes and queues that card", async (t) => {
  const remote = { id: 71, sku, details: "<p>Önceki açıklama</p>", target_keyword: "ürün" };
  const storeRequests = [];
  const { promotions } = fixture(t, {
    async fetchResponse(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/rest/v1/team_product_seo") return Response.json([]);
      assert.equal(pathname, "/functions/v1/team-ideasoft");
      const body = await request.json();
      storeRequests.push(body.operation);
      const merchant = { configured: true, id: remote.id };
      switch (body.operation) {
        case "product_preview":
          return Response.json({ ...merchant, remote, local: body.changes, confirmation: "test-signature" });
        case "product_push":
          assert.deepEqual(body.changes, { detail: { details: generatedDetails.draft_details } });
          assert.equal(body.confirmation, "test-signature");
          return Response.json({ ...merchant, updated: true, event_recorded: true });
        case "product":
          assert.equal(body.id, remote.id);
          return Response.json({ ...merchant, product: remote });
        default:
          assert.fail(`Unexpected operation ${body.operation}`);
      }
    },
  });
  const store = useStore(createPinia());
  await store.select(sku);
  await store.generateMeta();
  await store.generateDetails();
  connection.teamReachable.value = true;

  await store.openIdeasoftPreview(["keyword"]);
  assert.ok(store.ideasoftPreview);
  assert.equal(store.canCompleteProductDraft("meta"), false);
  store.closeIdeasoftPreview();

  await store.openIdeasoftPreview(["details"]);
  assert.ok(store.ideasoftPreview, store.toasts.at(-1)?.text);
  assert.equal(store.detail.local_details_draft, true);
  assert.equal(store.canCompleteProductDraft("details"), false);
  await store.confirmIdeasoftPush();
  assert.deepEqual(storeRequests, ["product_preview", "product_preview", "product_push", "product"]);
  assert.equal(store.canCompleteProductDraft("details"), false);
  assert.match(store.toasts.at(-1).text, /Mağazadaki değerler doğrulanamadı/);
  assert.deepEqual(promotions, []);

  // The store serves the saved content on the next read. Reopening the preview verifies it without a second PUT.
  remote.details = generatedDetails.draft_details;
  await store.openIdeasoftPreview(["details"]);
  assert.equal(storeRequests.at(-1), "product_preview");
  assert.equal(store.canCompleteProductDraft("details"), true);
  assert.equal(store.detail.details_status, "pending");
  assert.deepEqual(promotions, []);
  store.closeIdeasoftPreview();
  connection.teamReachable.value = false;
  await store.select(sku);
  await store.toggleDetailsDone();
  assert.equal(store.detail.details_status, "done");
  assert.equal(promotions.length, 1);
  assert.deepEqual(promotions[0].payload.changes, { ...generatedDetails, details_status: "done" });
  assert.equal(store.canCompleteProductDraft("meta"), false);
  await new Promise(setImmediate);
});

test("distinguishes a local write error after a successful Gemini response", async (t) => {
  const { operations, generationRequests } = fixture(t, { failLocalWrite: true });
  const store = useStore(createPinia());
  await store.select(sku);
  await store.generateDetails();
  assert.equal(generationRequests.length, 1);
  assert.equal(store.detail.local_details_draft, false);
  assert.deepEqual(operations, []);
  assert.match(store.toasts.at(-1).text, /Gemini yanıtı alındı\. Taslak bu cihaza kaydedilemedi/);
});
