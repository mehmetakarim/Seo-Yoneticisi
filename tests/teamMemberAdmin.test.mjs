import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// Ekip yönetimi işlevlerini (20261218003500_team_member_admin.sql) yerel PGlite üzerinde sınar.
// Canlı Supabase'e bağlanmaz.
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
const workspace = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const owner = "20000000-0000-4000-8000-000000000001";
const editor = "20000000-0000-4000-8000-000000000002";
const viewer = "20000000-0000-4000-8000-000000000003";
const outsider = "20000000-0000-4000-8000-000000000004";
const newcomer = "20000000-0000-4000-8000-000000000005";

async function createDb(t) {
  const { PGlite } = await import(pathToFileURL(resolve(process.env.KOBI_TEST_PGLITE_PATH)).href);
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', last_sign_in_at timestamptz);
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$uid$;
    create publication supabase_realtime;`);
  for (const name of ["20261118000000_team_pilot", "20261124002800_team_member_status", "20261218003500_team_member_admin"]) {
    await pg.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8"));
  }
  await pg.query(`insert into auth.users (id,email,raw_user_meta_data,last_sign_in_at) values
    ($1,'yonetici@example.com','{"display_name":"Ayşe Yönetici"}','2026-12-17 09:00+00'),
    ($2,'duzenleyici@example.com','{}',null),
    ($3,'izleyici@example.com','{"full_name":"İzleyen Kişi"}',null),
    ($4,'disarida@example.com','{}',null),
    ($5,'Yeni.Kisi@example.com','{}',null)`, [owner, editor, viewer, outsider, newcomer]);
  await pg.query("insert into public.workspaces (id,name) values ($1,'Satış'),($2,'Başka alan')", [workspace, other]);
  await pg.query(`insert into public.workspace_members (workspace_id,user_id,role) values
    ($1,$3,'owner'),($1,$4,'editor'),($1,$5,'viewer'),($2,$6,'owner')`, [workspace, other, owner, editor, viewer, outsider]);
  return pg;
}

async function as(pg, user, query, params = []) {
  return pg.transaction(async tx => {
    await tx.exec(`set local role ${user === "service" ? "service_role" : "authenticated"}`);
    if (user !== "service") await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    return (await tx.query(query, params)).rows;
  });
}
const members = (pg, user) => as(pg, user, "select * from public.team_workspace_members($1)", [workspace]);
const setRole = (pg, user, target, role) => as(pg, user, "select public.team_set_member_role($1,$2,$3)", [workspace, target, role]);
const remove = (pg, user, target) => as(pg, user, "select public.team_remove_member($1,$2)", [workspace, target]);
const roles = async pg => Object.fromEntries((await pg.query(
  "select user_id::text, role from public.workspace_members where workspace_id=$1", [workspace])).rows.map(r => [r.user_id, r.role]));

test("members see names and roles; only owners see e-mail and last sign-in", db, async t => {
  const pg = await createDb(t);
  const forOwner = await members(pg, owner);
  assert.deepEqual(forOwner.map(m => [m.display_name, m.role, m.email]), [
    ["Ayşe Yönetici", "owner", "yonetici@example.com"],
    ["duzenleyici", "editor", "duzenleyici@example.com"],
    ["İzleyen Kişi", "viewer", "izleyici@example.com"],
  ]);
  assert.ok(forOwner[0].last_sign_in_at);
  const forViewer = await members(pg, viewer);
  assert.deepEqual(forViewer.map(m => [m.display_name, m.role]), forOwner.map(m => [m.display_name, m.role]));
  assert.ok(forViewer.every(m => m.email === null && m.last_sign_in_at === null));
  assert.deepEqual(await members(pg, outsider), []);
  await assert.rejects(() => as(pg, owner, "select public.team_admin_account_exists('x@example.com')"), /permission denied/);
});

test("only owners change roles, and the last owner cannot be demoted or removed", db, async t => {
  const pg = await createDb(t);
  await assert.rejects(() => setRole(pg, editor, viewer, "editor"), /requires a workspace owner/);
  await assert.rejects(() => setRole(pg, outsider, viewer, "editor"), /requires a workspace owner/);
  await assert.rejects(() => setRole(pg, owner, viewer, "admin"), /Invalid member role/);
  await assert.rejects(() => setRole(pg, owner, outsider, "editor"), /member not found/);
  await assert.rejects(() => setRole(pg, owner, owner, "editor"), /at least one owner/);
  await assert.rejects(() => remove(pg, owner, owner), /at least one owner/);

  await setRole(pg, owner, viewer, "editor");
  await setRole(pg, owner, editor, "owner");
  // Başka yönetici varken kişi kendi yetkisini düşürebilir.
  await setRole(pg, owner, owner, "viewer");
  assert.deepEqual(await roles(pg), { [owner]: "viewer", [editor]: "owner", [viewer]: "editor" });
  await assert.rejects(() => setRole(pg, owner, viewer, "owner"), /requires a workspace owner/);
});

test("removing a member revokes access and cleans per-member data", db, async t => {
  const pg = await createDb(t);
  await as(pg, viewer, "select public.team_touch_member_status($1,'busy')", [workspace]);
  assert.equal((await pg.query("select count(*)::int as n from public.team_member_status where user_id=$1", [viewer])).rows[0].n, 1);
  await assert.rejects(() => remove(pg, editor, viewer), /requires a workspace owner/);
  await remove(pg, owner, viewer);
  assert.equal((await roles(pg))[viewer], undefined);
  assert.deepEqual(await members(pg, viewer), []);
  assert.equal((await pg.query("select count(*)::int as n from public.team_member_status where user_id=$1", [viewer])).rows[0].n, 0);
  await assert.rejects(() => remove(pg, owner, viewer), /member not found/);
});

test("the server-only add function checks the actor and refuses duplicates", db, async t => {
  const pg = await createDb(t);
  const add = (actor, email, role) => as(pg, "service", "select public.team_admin_add_member($1,$2,$3,$4) as r", [workspace, actor, email, role]);
  await assert.rejects(() => as(pg, owner, "select public.team_admin_add_member($1,$2,$3,$4)", [workspace, owner, "yeni.kisi@example.com", "viewer"]),
    /permission denied/);
  await assert.rejects(() => add(editor, "yeni.kisi@example.com", "viewer"), /requires a workspace owner/);
  await assert.rejects(() => add(outsider, "yeni.kisi@example.com", "viewer"), /requires a workspace owner/);
  await assert.rejects(() => add(owner, "yok@example.com", "viewer"), /Account not found/);
  await assert.rejects(() => add(owner, "yeni.kisi@example.com", "admin"), /Invalid member role/);
  assert.equal((await as(pg, "service", "select public.team_admin_account_exists(' YENI.kisi@example.com ') as r"))[0].r, true);
  const [{ r }] = await add(owner, " YENI.kisi@example.com ", "editor");
  assert.deepEqual(r, { user_id: newcomer, role: "editor" });
  assert.equal((await roles(pg))[newcomer], "editor");
  await assert.rejects(() => add(owner, "yeni.kisi@example.com", "viewer"), /already a workspace member/);
  // Başka çalışma alanının yöneticisi bu alana üye ekleyemez.
  await assert.rejects(() => add(outsider, "disarida@example.com", "viewer"), /requires a workspace owner/);
});
