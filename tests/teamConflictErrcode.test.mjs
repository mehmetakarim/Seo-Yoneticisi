import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { asMember, createKobidestekTestDb, owner, workspace } from "../scripts/kobidestek-test-db.mjs";

// 40001 (serialization failure) PostgREST'in işlemi sonsuza dek yeniden denemesine yol açıyordu.
// Göçten sonra hiçbir ekip işlevi bu kodu kullanmamalı; sürüm çakışması PT409 (HTTP 409) vermeli.
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
const with40001 = pg => pg.query(`select n.nspname || '.' || p.proname as name from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public','team_private') and p.prosrc like '%40001%' order by 1`).then(r => r.rows.map(row => row.name));

test("revision conflicts stop using the retryable serialization code", db, async t => {
  const pg = await createKobidestekTestDb();
  t.after(() => pg.close());
  const before = await with40001(pg);
  assert.ok(before.includes("public.team_transition_quote"), "the fixture should start with the faulty definition");
  const privileges = () => pg.query(`select has_function_privilege('authenticated', 'public.team_transition_quote(uuid,uuid,integer,text,text)', 'execute') as auth,
    has_function_privilege('anon', 'public.team_transition_quote(uuid,uuid,integer,text,text)', 'execute') as anon`).then(r => r.rows[0]);
  const grants = await privileges();

  const migration = await readFile(new URL("../supabase/migrations/20261218003800_team_conflict_errcode.sql", import.meta.url), "utf8");
  await pg.exec(migration);
  assert.deepEqual(await with40001(pg), []);
  assert.deepEqual(await privileges(), grants);
  // İkinci kez çalıştırmak zararsız.
  await pg.exec(migration);

  const quote = (await pg.query("select id, revision from public.team_quotes where workspace_id=$1 limit 1", [workspace])).rows[0];
  await pg.query("insert into public.team_quote_items (workspace_id,quote_id,name,qty,unit_price,tax_rate,sort) values ($1,$2,'Kalem',1,10,20,0)", [workspace, quote.id]);
  // Eski sürümle çağrı: kalıcı çakışma, yeniden denenebilir hata değil.
  await assert.rejects(() => asMember(pg, owner, "select public.team_transition_quote($1,$2,$3,'sent','')", [workspace, quote.id, quote.revision + 7]),
    { code: "PT409", message: /Revision conflict/ });
  // Doğru sürümle işlev eskisi gibi çalışır.
  await asMember(pg, owner, "select public.team_transition_quote($1,$2,$3,'sent','')", [workspace, quote.id, quote.revision]);
  const after = (await pg.query("select status, revision from public.team_quotes where id=$1", [quote.id])).rows[0];
  assert.deepEqual(after, { status: "sent", revision: quote.revision + 1 });
});
