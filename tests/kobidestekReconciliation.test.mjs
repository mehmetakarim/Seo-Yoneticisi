import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSales, mergeSalesSnapshot } from "../src/kobidestekReconciliation.ts";
import { basis, delta, fixture, period } from "./fixtures/kobidestek-sales.mjs";
import { actual, apply, createKobidestekTestDb, periodActual, state, viewer, workspace } from "../scripts/kobidestek-test-db.mjs";

const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
test("period report uses line date for volume and offer date for realized profit", () => {
  const report = compareSales(fixture, period, basis, ["TEST-019"]);
  assert.deepEqual(report.totals.map(t => [+t.source, +t.target, +t.difference]), [[360,350,10],[82,80,2],[30,30,0]]);
  assert.deepEqual(report.issues.missingCustomers, ["12"]);
  assert.deepEqual(report.issues.orphanLines, ["23"]);
  assert.deepEqual(report.issues.noSegment, ["11"]);
  assert.deepEqual(report.issues.numberCollisions, ["TEST-019"]);
  assert.deepEqual(report.daily.map(o => o.lineCount), [1,1]);
  const oldMonth = compareSales(fixture, { ...period, legacyMonthEnd: true }, basis);
  assert.deepEqual(oldMonth.totals.map(t => +t.source), [200,50,30]);
});

test("unresolved numbers do not turn into zero and duplicate source keys fail", () => {
  const changed = { ...fixture, lines: [{ ...fixture.lines[0], price: "1,200" }, ...fixture.lines.slice(1)] };
  assert.deepEqual(compareSales(changed, period, basis).issues.invalidLines, ["21"]);
  assert.throws(() => mergeSalesSnapshot(fixture, { ...delta, lines: [...delta.lines, ...delta.lines] }), /yineleniyor/);
});

test("decimal commas normalize in preview and retain original source metadata", db, async t => {
  const changed = { ...fixture, lines: [{ ...fixture.lines[0], profitability: "-1,25", price: "100,50" }, ...fixture.lines.slice(1)] };
  const report = compareSales(changed, period, basis);
  assert.deepEqual(report.issues.invalidLines, []);
  const offer = report.projections.offers.find(o => o.items.some(item => item.id === changed.lines[0].id));
  assert.equal(offer.items.find(item => item.id === changed.lines[0].id).unit_price, "100.500000");
  assert.equal(offer.legacy.items.find(item => item.id === changed.lines[0].id).profitability, "-1,25");
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  await apply(db, 0, changed, report.projections);
  assert.deepEqual(Object.values(await periodActual(db, period)).map(Number), report.totals.map(row => Number(row.target)));
});

test("customer source fields survive customer-only rehearsal and replay unchanged", db, async t => {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  const original = { postcode: "00120", isCorporate: null, isDealer: 0, address: "", authorized_mail: null };
  const source = { ...fixture, customers: [{ ...fixture.customers[0], source_fields: original }], offers: [], lines: [] };
  const { projections } = compareSales(source, period, basis);
  const first = await apply(db, 0, source, projections);
  const repeat = await apply(db, first.revision, source, projections);
  const { rows } = await db.query("select kobidestek_legacy from public.team_contacts where workspace_id=$1", [workspace]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].kobidestek_legacy.source_fields, original);
  assert.deepEqual([first.customers, first.offers,first.lines, repeat.customers, repeat.unchanged], [1,0,0,0,true]);
});

test("database import supports repeat, delta, collisions, denied writers and atomic conflicts", db, async t => {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  const prep = s => compareSales(s, period, basis).projections;
  const first = await apply(db, 0, fixture, prep(fixture));
  assert.equal(first.revision, 1);
  assert.deepEqual(first.number_collisions, ["TEST-019"]);
  const firstTotals = await actual(db);
  assert.deepEqual([firstTotals.customers, firstTotals.offers, firstTotals.lines, +firstTotals.subtotal, +firstTotals.won_gross], [1,2,2,350,180]);
  assert.deepEqual(Object.values(await periodActual(db, period)).map(Number), [350,80,30]);
  assert.deepEqual(Object.values(await periodActual(db, { ...period, legacyMonthEnd: true })).map(Number), [200,50,30]);
  assert.equal((await apply(db, 0, fixture, prep(fixture))).unchanged, true);
  const before = await state(db);
  assert.deepEqual(before.source, fixture);
  const idBefore = (await db.query("select id,no,contact_id,sent_at,closed_at from public.team_quotes where kobidestek_legacy->>'id'='12'")).rows[0];
  assert.equal(idBefore.contact_id, null);
  assert.equal(idBefore.sent_at, null);
  assert.equal(idBefore.closed_at, null);

  const latest = mergeSalesSnapshot(before.source, delta);
  await assert.rejects(() => apply(db, 1, latest, prep(latest), viewer), /requires a workspace owner/);
  await assert.rejects(() => apply(db, 0, latest, prep(latest)), /Refresh the source preview/);
  const result = await apply(db, 1, latest, prep(latest));
  assert.equal(result.revision, 2);
  assert.equal(result.customers, 0);
  assert.equal(result.offers, 1);
  assert.equal(result.lines, 1);
  const post = await actual(db);
  assert.equal(+post.subtotal, 400);
  assert.equal(+post.won_gross, 240);
  assert.equal(post.lines, 2);
  assert.deepEqual(Object.values(await periodActual(db, period)).map(Number), [400,90,40]);
  const idAfter = (await db.query("select id,no,contact_id,sent_at,closed_at from public.team_quotes where kobidestek_legacy->>'id'='12'")).rows[0];
  assert.deepEqual(idAfter, idBefore);

  const revertingStatus = { ...latest, offers: latest.offers.map(o => o.id === "12" ? { ...o, status_id: "19", customer_id: "1" } : o) };
  await apply(db, 2, revertingStatus, prep(revertingStatus));
  assert.equal((await db.query("select count(*)::int as n from public.team_contact_events")).rows[0].n, 0);

  await db.query("update public.team_quotes set note='edited in destination',revision=revision+1 where workspace_id=$1 and id=$2", [workspace,idBefore.id]);
  const conflicting = { ...revertingStatus, customers: [{ ...fixture.customers[0], company: "new source value" }],
    offers: revertingStatus.offers.map(o => o.id === "12" ? { ...o, note: "should fail" } : o) };
  await assert.rejects(() => apply(db, 3, conflicting, prep(conflicting)), /Offer changed in destination/);
  assert.equal((await state(db)).revision, 3);
  assert.equal((await db.query("select company from public.team_contacts where kobidestek_legacy is not null")).rows[0].company, fixture.customers[0].company);
});
