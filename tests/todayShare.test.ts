import { test } from "node:test";
import assert from "node:assert/strict";
import { claimOrder, shareCandidates, shareKey, shareOf, teamProgress, trackOf } from "../src/todayShare.ts";

const item = (kind: string, ref: string, bucket: string, done = false) =>
  ({ reference: { kind, ref }, bucket, done, title: ref, reason: "", clicks: 0, score: 0, page: "", focus_id: ref, minutes: 1, minutes_measured: false, also: [] }) as never;
const refs = (items: { reference: { ref: string } }[]) => items.map((entry) => entry.reference.ref);

test("iş rolü konudan çıkar: sepet ve müşteri satış, kalanı içerik", () => {
  assert.equal(trackOf({ bucket: "abandoned" } as never), "sales");
  assert.equal(trackOf({ bucket: "contact" } as never), "sales");
  for (const bucket of ["sold_page", "no_sales", "cost", "content", "leak", "urgent"]) {
    assert.equal(trackOf({ bucket } as never), "content", bucket);
  }
});

test("pay alma sırası her türün en değerlisini öne alır", () => {
  const pool = [item("page", "s1", "leak"), item("page", "s2", "leak"), item("page", "s3", "leak"), item("cart", "c1", "abandoned"), item("cost", "f1", "cost")];
  assert.deepEqual(refs(claimOrder(pool)), ["s1", "c1", "f1", "s2", "s3"]);
});

test("aday listesi rolü ve tamamlanma bilgisini taşır", () => {
  const pool = [item("cart", "c1", "abandoned", true), item("page", "s1", "leak")];
  assert.deepEqual(shareCandidates(pool), [
    { kind: "cart", reference: "c1", track: "sales", done: true },
    { kind: "page", reference: "s1", track: "content", done: false },
  ]);
});

test("dağıtım biliniyorsa yalnızca üyenin aldığı işler görünür", () => {
  const pool = [item("cart", "c1", "abandoned"), item("cart", "c2", "abandoned"), item("cart", "c3", "abandoned"), item("page", "s1", "leak")];
  const state = { day: "2026-12-31", role: "sales" as const, daily: 15, mine: [shareKey({ kind: "cart", ref: "c2" } as never)], taken: [shareKey({ kind: "cart", ref: "c1" } as never)] };
  const share = shareOf(pool, state, "2026-12-31");
  assert.deepEqual(refs(share.items), ["c2"]);
  assert.equal(share.confirmed, true);
  // c3 boşta; c1 başkasında, s1 rolüne uymuyor.
  assert.equal(share.spare, 1);
});

test("dünün dağıtımı bugün geçerli değildir; rol ve sayı korunur", () => {
  const pool = [item("cart", "c1", "abandoned"), item("cart", "c2", "abandoned"), item("page", "s1", "leak")];
  const state = { day: "2026-12-30", role: "sales" as const, daily: 1, mine: [shareKey({ kind: "cart", ref: "c2" } as never)], taken: [] };
  const share = shareOf(pool, state, "2026-12-31");
  assert.equal(share.confirmed, false);
  assert.deepEqual(refs(share.items), ["c1"]);
  assert.equal(share.spare, 1);
});

test("dağıtım hiç bilinmiyorsa en değerli işler varsayılan sayı kadar gösterilir", () => {
  const pool = Array.from({ length: 20 }, (_, index) => item("page", `s${index}`, "leak"));
  const share = shareOf(pool, null, "2026-12-31");
  assert.equal(share.items.length, 15);
  assert.equal(share.role, "all");
  assert.equal(share.spare, 5);
});

test("ekip takibi: çok bitiren önce, iş almayan izleyici listede yok", () => {
  const rows = teamProgress([
    { id: "a", name: "Ayşe", role: "sales", daily: 15, assigned: 9 },
    { id: "b", name: "Burak", role: "content", daily: 15, assigned: 12 },
    { id: "c", name: "Can", role: "all", daily: 0, assigned: 0 },
  ], new Map([["b", 4], ["a", 1]]), "a");
  assert.deepEqual(rows.map((row) => [row.name, row.done, row.assigned, row.me]), [["Burak", 4, 12, false], ["Ayşe", 1, 9, true]]);
});

test("teklif sahibi etiketi yalnızca üyenin elindeki işlerde görünür", () => {
  const pool = [item("contact", "k1", "contact"), item("contact", "k2", "contact")];
  const key = (ref: string) => shareKey({ kind: "contact", ref } as never);
  const state = { day: "2026-12-31", role: "all" as const, daily: 15, mine: [key("k1")], taken: [], owned: [key("k1"), key("k2")] };
  assert.deepEqual(shareOf(pool, state, "2026-12-31").owned, [key("k1")]);
  // Sunucu eski ya da dağıtım dünden kalmışsa etiket çizilmez.
  assert.deepEqual(shareOf(pool, { ...state, owned: undefined }, "2026-12-31").owned, []);
  assert.deepEqual(shareOf(pool, state, "2027-01-01").owned, []);
});
