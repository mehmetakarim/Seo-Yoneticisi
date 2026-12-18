import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// IdeaSoft OAuth depolama işlevlerini (20261218003700_team_ideasoft_oauth.sql) yerel PGlite üzerinde
// sınar. Supabase Vault yerine aynı arayüzü taşıyan küçük bir taklit kullanılır; canlıya bağlanmaz.
const db = { skip: !process.env.KOBI_TEST_PGLITE_PATH && "KOBI_TEST_PGLITE_PATH tanımlı değil" };
const workspace = "10000000-0000-4000-8000-000000000001";
const owner = "20000000-0000-4000-8000-000000000001";
const editor = "20000000-0000-4000-8000-000000000002";
const origin = "https://magaza.myideasoft.com";
const hash = n => String(n).repeat(64).slice(0, 64);

async function createDb(t) {
  const { PGlite } = await import(pathToFileURL(resolve(process.env.KOBI_TEST_PGLITE_PATH)).href);
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$uid$;
    create publication supabase_realtime;
    create schema vault;
    create table vault.secrets (id uuid primary key default gen_random_uuid(), secret text not null);
    create view vault.decrypted_secrets as select id, secret as decrypted_secret from vault.secrets;
    create function vault.create_secret(new_secret text, new_name text, new_description text) returns uuid language sql as
      $v$insert into vault.secrets (secret) values (new_secret) returning id$v$;
    create function vault.update_secret(target uuid, new_secret text) returns void language sql as
      $v$update vault.secrets set secret = new_secret where id = target$v$;`);
  await pg.exec(await readFile(new URL("../supabase/migrations/20261118000000_team_pilot.sql", import.meta.url), "utf8"));
  await pg.exec(`create table team_private.ideasoft_tokens (
    workspace_id uuid primary key references public.workspaces(id), origin text not null,
    vault_secret_id uuid not null unique, version bigint not null, rotated_by uuid not null,
    rotated_at timestamptz not null default clock_timestamp());`);
  await pg.exec(await readFile(new URL("../supabase/migrations/20261218003700_team_ideasoft_oauth.sql", import.meta.url), "utf8"));
  await pg.query("insert into auth.users (id) values ($1),($2)", [owner, editor]);
  await pg.query("insert into public.workspaces (id,name) values ($1,'Ekip')", [workspace]);
  await pg.query("insert into public.workspace_members (workspace_id,user_id,role) values ($1,$2,'owner'),($1,$3,'editor')", [workspace, owner, editor]);
  await pg.exec("grant usage on schema vault to service_role");
  return pg;
}

async function call(pg, role, query, params = []) {
  return pg.transaction(async tx => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query(query, params)).rows[0];
  });
}
const service = (pg, query, params) => call(pg, "service_role", query, params);
const begin = (pg, who, n, id = "client-1", secret = "secret-1") =>
  service(pg, "select public.team_ideasoft_oauth_begin($1,$2,$3,$4,$5,$6)", [workspace, who, origin, id, secret, hash(n)]);
const status = async pg => (await service(pg, "select public.team_ideasoft_oauth_status($1) as r", [workspace])).r;
const claim = async pg => (await service(pg, "select public.team_ideasoft_oauth_claim($1,$2) as r", [workspace, origin])).r;
const accessToken = async pg => (await pg.query(
  "select s.secret, t.version from team_private.ideasoft_tokens t join vault.secrets s on s.id=t.vault_secret_id")).rows[0];
const secrets = async pg => (await pg.query("select count(*)::int as n from vault.secrets")).rows[0].n;

test("an owner connects once; the callback stores both tokens and clears the one-time state", db, async t => {
  const pg = await createDb(t);
  await assert.rejects(() => begin(pg, editor, 1), /Only a workspace owner/);
  await assert.rejects(() => call(pg, "authenticated", "select public.team_ideasoft_oauth_status($1)", [workspace]), /permission denied/);
  assert.deepEqual(await status(pg), { connected: false, pending: false });

  await begin(pg, owner, 1);
  assert.equal((await status(pg)).pending, true);
  const pending = (await service(pg, "select public.team_ideasoft_oauth_pending($1) as r", [hash(1)])).r;
  assert.deepEqual(pending, { workspace, origin, client_id: "client-1", client_secret: "secret-1" });
  assert.equal((await service(pg, "select public.team_ideasoft_oauth_pending($1) as r", [hash(9)])).r, null);

  const done = await service(pg, "select public.team_ideasoft_oauth_complete($1,$2,$3,$4) as r", [hash(1), "access-1", "refresh-1", 86400]);
  assert.equal(done.r, workspace);
  const now = await status(pg);
  assert.deepEqual([now.connected, now.needs_reauth, now.pending, now.origin], [true, false, false, origin]);
  assert.deepEqual(await accessToken(pg), { secret: "access-1", version: 1 });
  // State tek kullanımlık.
  await assert.rejects(() => service(pg, "select public.team_ideasoft_oauth_complete($1,$2,$3,$4)", [hash(1), "x", "y", 86400]), /expired/);
  assert.deepEqual((await claim(pg)), { status: "fresh" });
});

test("only one caller refreshes at a time and the rotated refresh token replaces the old one", db, async t => {
  const pg = await createDb(t);
  assert.deepEqual(await claim(pg), { status: "none" });
  await begin(pg, owner, 1);
  await service(pg, "select public.team_ideasoft_oauth_complete($1,$2,$3,$4)", [hash(1), "access-1", "refresh-1", 86400]);
  await pg.query("update team_private.ideasoft_oauth set access_expires_at = clock_timestamp() + interval '2 minutes'");

  const first = await claim(pg);
  assert.deepEqual([first.status, first.client_id, first.client_secret, first.refresh_token], ["refresh", "client-1", "secret-1", "refresh-1"]);
  assert.deepEqual(await claim(pg), { status: "busy" });
  // Yanlış hak sahibi sonucu yazamaz.
  assert.equal((await service(pg, "select public.team_ideasoft_oauth_refreshed($1,$2,$3,$4,$5,$6) as r",
    [workspace, "30000000-0000-4000-8000-000000000001", "bad", "bad", 86400, false])).r, false);
  assert.equal((await service(pg, "select public.team_ideasoft_oauth_refreshed($1,$2,$3,$4,$5,$6) as r",
    [workspace, first.claim, "access-2", "refresh-2", 86400, false])).r, true);
  assert.deepEqual(await accessToken(pg), { secret: "access-2", version: 2 });
  assert.deepEqual(await claim(pg), { status: "fresh" });

  // Geçici hata: hak bırakılır, sonraki istek yeniden dener ve yeni yenileme token'ını alır.
  await pg.query("update team_private.ideasoft_oauth set access_expires_at = clock_timestamp()");
  const second = await claim(pg);
  assert.equal(second.refresh_token, "refresh-2");
  await service(pg, "select public.team_ideasoft_oauth_refreshed($1,$2,null,null,null,false)", [workspace, second.claim]);
  const third = await claim(pg);
  assert.equal(third.status, "refresh");
  // IdeaSoft reddederse yeniden yetkilendirme istenir.
  await service(pg, "select public.team_ideasoft_oauth_refreshed($1,$2,null,null,null,true)", [workspace, third.claim]);
  assert.deepEqual(await claim(pg), { status: "reauth" });
  assert.equal((await status(pg)).needs_reauth, true);
});

test("reconnecting keeps the working connection until the new approval completes, and leaves no stray secrets", db, async t => {
  const pg = await createDb(t);
  await begin(pg, owner, 1);
  await service(pg, "select public.team_ideasoft_oauth_complete($1,$2,$3,$4)", [hash(1), "access-1", "refresh-1", 86400]);
  assert.equal(await secrets(pg), 2);

  // Kullanıcı panelde reddetti: etkin bağlantı aynen durur.
  await begin(pg, owner, 2, "client-2", "secret-2");
  await service(pg, "select public.team_ideasoft_oauth_fail($1,$2)", [hash(2), "access_denied"]);
  const denied = await status(pg);
  assert.deepEqual([denied.connected, denied.pending, denied.pending_error], [true, false, "access_denied"]);
  assert.equal(await secrets(pg), 2);
  assert.deepEqual(await claim(pg), { status: "fresh" });

  // Yarım kalan deneme üzerine yenisi başlatılır ve tamamlanır.
  await begin(pg, owner, 3, "client-3", "secret-3");
  await begin(pg, owner, 4, "client-4", "secret-4");
  assert.equal((await service(pg, "select public.team_ideasoft_oauth_pending($1) as r", [hash(3)])).r, null);
  await service(pg, "select public.team_ideasoft_oauth_complete($1,$2,$3,$4)", [hash(4), "access-4", "refresh-4", 86400]);
  assert.equal(await secrets(pg), 2);
  await pg.query("update team_private.ideasoft_oauth set access_expires_at = clock_timestamp()");
  const next = await claim(pg);
  assert.deepEqual([next.client_id, next.client_secret, next.refresh_token], ["client-4", "secret-4", "refresh-4"]);
  assert.deepEqual(await accessToken(pg), { secret: "access-4", version: 2 });
});
