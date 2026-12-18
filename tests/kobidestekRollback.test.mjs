import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { compareSales } from "../src/kobidestekReconciliation.ts";
import { basis, fixture, period } from "./fixtures/kobidestek-sales.mjs";
import { apply, checkpoint, createKobidestekTestDb, reverseNewStage, workspace } from "../scripts/kobidestek-test-db.mjs";
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };

async function verifyBackup(db, expected) {
  const { PGlite } = await import(pathToFileURL(process.env.KOBI_TEST_PGLITE_PATH).href);
  const restored = new PGlite({ loadDataDir: await db.dumpDataDir() });
  try {
    assert.deepEqual(await checkpoint(restored), expected);
  } finally {
    await restored.close();
  }
}

test("customer then quote cutover: restore backups and reverse stages independently", db, async t => {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  await db.query("insert into public.team_contacts (workspace_id,name) values ($1,'Baseline contact')", [workspace]);
  const before = await checkpoint(db);
  await verifyBackup(db, before);
  const customerSource = { ...fixture, offers: [], lines: [] };
  const applyStage = (revision, source) => apply(db, revision, source, compareSales(source, period, basis).projections);
  const first = await applyStage(0, customerSource);
  const customers = await checkpoint(db);
  await verifyBackup(db, customers);
  const second = await applyStage(first.revision, fixture);
  const sales = await checkpoint(db);
  assert.equal(second.customers, 0);
  assert.equal(second.offers, fixture.offers.length);
  await verifyBackup(db, sales);
  await reverseNewStage(db, customers, sales, "offer");
  assert.deepEqual(await checkpoint(db), customers);
  await reverseNewStage(db, before, customers, "customer");
  assert.deepEqual(await checkpoint(db), before);
  await applyStage(0, customerSource);
  const retry = await applyStage(1, fixture);
  assert.equal(retry.lines, second.lines);
  const replay = await applyStage(retry.revision, fixture);
  assert.equal(replay.unchanged, true);
});

test("rollback preserves later quote edits and related customer history", db, async t => {
  const db = await createKobidestekTestDb();
  t.after(() => db.close());
  const before = await checkpoint(db);
  const customerSource = { ...fixture, offers: [], lines: [] };
  await apply(db, 0, customerSource, compareSales(customerSource, period, basis).projections);
  const customers = await checkpoint(db);
  await apply(db, 1, fixture, compareSales(fixture, period, basis).projections);
  const sales = await checkpoint(db);
  await db.query("update public.team_quote_items set unit_price=unit_price+1 where workspace_id=$1", [workspace]);
  const edited = await checkpoint(db);
  await assert.rejects(reverseNewStage(db, customers, sales, "offer"), /Rollback conflict in items/);
  assert.deepEqual(await checkpoint(db), edited);
  await db.query("update public.team_quote_items set unit_price=unit_price-1 where workspace_id=$1", [workspace]);
  await reverseNewStage(db, customers, sales, "offer");
  const [contact] = customers.contacts;
  await db.query(`insert into public.team_contact_tags (workspace_id,contact_id,tag) values ($1,$2,'Keep')`, [workspace, contact.id]);
  const withHistory = await checkpoint(db);
  await assert.rejects(reverseNewStage(db, before, customers, "customer"), { code: "23503" });
  assert.deepEqual(await checkpoint(db), withHistory);
  const tag = await db.query("select tag from public.team_contact_tags where workspace_id=$1", [workspace]);
  assert.deepEqual(tag.rows, [{ tag: "Keep" }]);
});
