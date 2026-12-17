import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { compareSales } from "../src/kobidestekReconciliation.ts";
import { basis, fixture, period } from "./fixtures/kobidestek-sales.mjs";
import { apply, createKobidestekTestDb, workspace } from "../scripts/kobidestek-test-db.mjs";
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };

const tables = [
  ["contacts", "public.team_contacts", "id"],
  ["quotes", "public.team_quotes", "id"],
  ["items", "public.team_quote_items", "id"],
  ["records", "team_private.kobidestek_import_records", "target_id"],
  ["state", "team_private.kobidestek_import_state", "workspace_id"],
];
async function checkpoint(db) {
  const result = {};
  for (const [name, table, key] of tables) {
    result[name] = (await db.query(`select * from ${table} where workspace_id=$1 order by ${key}`, [workspace])).rows;
  }
  return result;
}

async function verifyBackup(db, expected) {
  const { PGlite } = await import(pathToFileURL(process.env.KOBI_TEST_PGLITE_PATH).href);
  const restored = new PGlite({ loadDataDir: await db.dumpDataDir() });
  try {
    assert.deepEqual(await checkpoint(restored), expected);
  } finally {
    await restored.close();
  }
}

// This rehearsal reverses only newly created import rows. Pre-existing destination rows
// are compared as part of the verification and are never restored by this operation.
async function reverseNewStage(db, before, after, kind) {
  return db.transaction(async tx => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [workspace]);
    await tx.exec(`lock table public.team_contacts, public.team_quotes, public.team_quote_items,
      team_private.kobidestek_import_records, team_private.kobidestek_import_state in share row exclusive mode`);
    const actual = await checkpoint(tx);
    const beforeReceipts = new Set(before.records.map(row => row.target_id));
    const targets = after.records.filter(row => !beforeReceipts.has(row.target_id));
    assert.ok(targets.length && targets.every(row => row.kind === kind), "Stage contains unexpected receipt types");
    const ids = targets.map(row => row.target_id);
    const affected = new Set(ids);
    const same = (name, predicate) => assert.deepEqual(actual[name].filter(predicate), after[name].filter(predicate),
      `Rollback conflict in ${name}`);
    same("state", () => true);
    same("records", row => affected.has(row.target_id));
    if (kind === "offer") {
      same("quotes", row => affected.has(row.id));
      same("items", row => affected.has(row.quote_id));
      await tx.query("delete from public.team_quote_items where workspace_id=$1 and quote_id=any($2::uuid[])", [workspace, ids]);
      await tx.query("delete from public.team_quotes where workspace_id=$1 and id=any($2::uuid[])", [workspace, ids]);
    } else {
      same("contacts", row => affected.has(row.id));
      await tx.query("delete from public.team_contacts where workspace_id=$1 and id=any($2::uuid[])", [workspace, ids]);
    }
    await tx.query("delete from team_private.kobidestek_import_records where workspace_id=$1 and target_id=any($2::uuid[])", [workspace, ids]);
    if (before.state.length) {
      const [previous] = before.state;
      await tx.query(`update team_private.kobidestek_import_state set revision=$2,source_snapshot=$3,projection=$4
        where workspace_id=$1`, [workspace, previous.revision, JSON.stringify(previous.source_snapshot), JSON.stringify(previous.projection)]);
    } else {
      await tx.query("delete from team_private.kobidestek_import_state where workspace_id=$1", [workspace]);
    }
  });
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
