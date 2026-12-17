import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const workspace = "10000000-0000-4000-8000-000000000001";
export const owner = "20000000-0000-4000-8000-000000000001";
export const viewer = "20000000-0000-4000-8000-000000000002";

export async function createKobidestekTestDb() {
  const pglite = process.env.KOBI_TEST_PGLITE_PATH;
  if (!pglite) throw new Error("Set KOBI_TEST_PGLITE_PATH to the local PGlite dist/index.js file.");
  const { PGlite } = await import(pathToFileURL(resolve(pglite)).href);
  const db = new PGlite();
  await db.exec("create role anon;\ncreate role authenticated;\ncreate role service_role;\ncreate schema auth;\ncreate table auth.users (id uuid primary key);\ngrant usage on schema auth to authenticated;\ncreate function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$uid$;\ncreate publication supabase_realtime;");
  for (const name of [
    "20261118000000_team_pilot",
    "20261118000100_team_quote_workflow",
    "20261118000200_team_contact_workflow",
    "20261118000400_team_contact_sync",
    "20261118000500_team_quote_sync",
    "20261119000900_team_sync_conflict_http",
    "20261124002600_team_quote_lifecycle",
    "20261125003100_team_quote_contact_activity",
    "20261211003300_team_sales_details",
    "20261211003400_team_kobidestek_rehearsal",
  ]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8"));
  }
  await db.query("insert into auth.users (id) values ($1),($2)", [owner, viewer]);
  await db.query("insert into public.workspaces (id,name) values ($1,'İzole satış alanı')", [workspace]);
  await db.query("insert into public.workspace_members (workspace_id,user_id,role) values ($1,$2,'owner'),($1,$3,'viewer')", [workspace, owner, viewer]);
  await db.query("insert into public.team_quotes (workspace_id,no) values ($1,'TEST-019')", [workspace]);
  return db;
}

export async function asMember(db, user, query, params) {
  return db.transaction(async tx => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    return tx.query(query, params);
  });
}

export async function apply(db, expected, source, projection, user = owner) {
  const { rows: [row] } = await asMember(db, user, "select public.team_apply_kobidestek_batch($1,$2,$3,$4) as result",
    [workspace, expected, JSON.stringify(source), JSON.stringify(projection)]);
  return row.result;
}

export async function state(db) {
  const { rows: [row] } = await asMember(db, owner, "select public.team_kobidestek_import_state($1) as result", [workspace]);
  return row.result;
}

export async function periodActual(db, period) {
  const { rows: [row] } = await db.query(`
    with data as (
      select q.status, q.created_at at time zone 'Europe/Istanbul' as offer_date,
        (raw.value->>'created_at')::timestamp as line_date,
        replace(raw.value->>'profitability', ',', '.')::numeric * i.qty as profit, i.qty*i.unit_price as volume
      from public.team_quotes q
      join public.team_quote_items i on i.workspace_id=q.workspace_id and i.quote_id=q.id
      join lateral jsonb_array_elements(q.kobidestek_legacy->'items') raw(value)
        on i.id=team_private.kobidestek_target_id(q.workspace_id,'item',
          (q.kobidestek_legacy->>'id') || '/' || (raw.value->>'id'))
      where q.workspace_id=$1 and q.kobidestek_legacy is not null
    )
    select
      coalesce(sum(volume) filter(where line_date::date between $2 and $3
        and (not $4 or line_date <= $3::date)),0)::text as "Teklif tutarı",
      coalesce(sum(profit) filter(where line_date::date between $2 and $3
        and (not $4 or line_date <= $3::date)),0)::text as "Kalem kârlılığı",
      coalesce(sum(profit) filter(where status='won' and offer_date::date between $2 and $3),0)::text as "Sipariş net kârlılığı"
    from data`, [workspace, period.from, period.through, !!period.legacyMonthEnd]);
  return row;
}

export async function actual(db) {
  const { rows: [row] } = await db.query("select\n  (select count(*)::integer from public.team_contacts where workspace_id=$1 and kobidestek_legacy is not null) as customers,\n  count(distinct q.id)::integer as offers, count(i.id)::integer as lines,\n  coalesce(sum(i.qty*i.unit_price),0)::text as subtotal,\n  coalesce(sum(i.qty * i.unit_price * (1 + i.tax_rate/100)) filter(where q.status='won'),0)::text as won_gross\n  from public.team_quotes q left join public.team_quote_items i on i.workspace_id=q.workspace_id and i.quote_id=q.id\n  where q.workspace_id=$1 and q.kobidestek_legacy is not null", [workspace]);
  return row;
}
