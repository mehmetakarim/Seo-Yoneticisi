import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// İletildi / okundu işaretlerini (20261218003600_team_direct_message_receipts.sql) yerel PGlite
// üzerinde sınar. Canlı Supabase'e bağlanmaz.
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
const workspace = "10000000-0000-4000-8000-000000000001";
const ayse = "20000000-0000-4000-8000-000000000001";
const burak = "20000000-0000-4000-8000-000000000002";
const cem = "20000000-0000-4000-8000-000000000003";
const outsider = "20000000-0000-4000-8000-000000000004";
const id = n => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function createDb(t) {
  const { PGlite } = await import(pathToFileURL(resolve(process.env.KOBI_TEST_PGLITE_PATH)).href);
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$uid$;
    create publication supabase_realtime;`);
  for (const name of ["20261118000000_team_pilot", "20261124002500_team_direct_messages", "20261218003600_team_direct_message_receipts"]) {
    await pg.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8"));
  }
  await pg.query("insert into auth.users (id,email) values ($1,'a@x.com'),($2,'b@x.com'),($3,'c@x.com'),($4,'d@x.com')", [ayse, burak, cem, outsider]);
  await pg.query("insert into public.workspaces (id,name) values ($1,'Ekip')", [workspace]);
  await pg.query("insert into public.workspace_members (workspace_id,user_id,role) values ($1,$2,'owner'),($1,$3,'editor'),($1,$4,'viewer')",
    [workspace, ayse, burak, cem]);
  return pg;
}

async function as(pg, user, query, params = []) {
  return pg.transaction(async tx => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    return (await tx.query(query, params)).rows;
  });
}
const send = (pg, from, to, n) => as(pg, from, "select public.team_send_direct_message($1,$2,$3,$4)", [workspace, to, id(n), `Mesaj ${n}`]);
const mark = (pg, user, sender, through, read) =>
  as(pg, user, "select public.team_mark_direct_messages($1,$2,$3,$4) as n", [workspace, sender, through, read]).then(r => r[0].n);
const states = async (pg, user) => Object.fromEntries((await as(pg, user,
  "select id, delivered_at is not null as delivered, read_at is not null as read from public.team_direct_messages order by created_at, id"))
  .map(r => [r.id.slice(-2), `${r.delivered ? "D" : "-"}${r.read ? "R" : "-"}`]));

test("the recipient marks delivery for everyone and reading per conversation, up to a message", db, async t => {
  const pg = await createDb(t);
  await send(pg, ayse, burak, 1);
  await send(pg, ayse, burak, 2);
  await send(pg, cem, burak, 3);
  await send(pg, ayse, burak, 4);
  await send(pg, burak, ayse, 5);
  assert.deepEqual(await states(pg, burak), { "01": "--", "02": "--", "03": "--", "04": "--", "05": "--" });

  // Uygulama açıldığında: o ana kadar gelen her şey iletildi.
  assert.equal(await mark(pg, burak, null, id(3), false), 3);
  assert.deepEqual(await states(pg, burak), { "01": "D-", "02": "D-", "03": "D-", "04": "--", "05": "--" });

  // Ayşe ile konuşma okunuyor: yalnızca Ayşe'nin mesajları okundu olur, sonraki mesaj da iletilmiş sayılır.
  assert.equal(await mark(pg, burak, ayse, id(4), true), 3);
  assert.deepEqual(await states(pg, burak), { "01": "DR", "02": "DR", "03": "D-", "04": "DR", "05": "--" });

  // Tekrar işaretleme bir şey değiştirmez, zamanlar ilk değerinde kalır.
  const before = await as(pg, ayse, "select id, delivered_at, read_at from public.team_direct_messages where sender_id=$1 order by id", [ayse]);
  assert.equal(await mark(pg, burak, ayse, id(4), true), 0);
  assert.equal(await mark(pg, burak, null, id(4), false), 0);
  assert.deepEqual(await as(pg, ayse, "select id, delivered_at, read_at from public.team_direct_messages where sender_id=$1 order by id", [ayse]), before);
  // Gönderen kendi mesajlarının durumunu görür.
  assert.ok(before.every(r => r.delivered_at && r.read_at && r.read_at >= r.delivered_at));
});

test("only the recipient can mark, and only messages addressed to them", db, async t => {
  const pg = await createDb(t);
  await send(pg, ayse, burak, 1);
  await send(pg, burak, ayse, 2);
  // Gönderen kendi mesajını okundu yapamaz; üçüncü kişi ve üye olmayan da yapamaz.
  await assert.rejects(() => mark(pg, ayse, ayse, id(1), true), /Invalid receipt/);
  await assert.rejects(() => mark(pg, cem, ayse, id(1), true), /Invalid receipt/);
  await assert.rejects(() => mark(pg, outsider, ayse, id(1), true), /access denied/);
  // Okundu için gönderici zorunlu; sınır mesajı gönderici ile eşleşmeli.
  await assert.rejects(() => mark(pg, burak, null, id(1), true), /Invalid receipt/);
  await assert.rejects(() => mark(pg, burak, cem, id(1), false), /Invalid receipt/);
  // Alıcı da Ayşe'ye giden mesajı (kendi gönderdiğini) işaretleyemez.
  await assert.rejects(() => mark(pg, burak, null, id(2), false), /Invalid receipt/);
  // Sütunlar doğrudan güncellenemez.
  await assert.rejects(() => as(pg, burak, "update public.team_direct_messages set read_at=now() where id=$1", [id(1)]), /permission denied/);
  assert.deepEqual(await states(pg, ayse), { "01": "--", "02": "--" });
});

test("a removed member can no longer mark messages", db, async t => {
  const pg = await createDb(t);
  await send(pg, ayse, cem, 1);
  await pg.query("delete from public.workspace_members where user_id=$1", [cem]);
  await assert.rejects(() => mark(pg, cem, ayse, id(1), true), /access denied/);
});
