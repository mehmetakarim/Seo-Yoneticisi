create table team_private.backup_imports (
  workspace_id uuid not null references public.workspaces(id),
  imported_by uuid not null,
  source text not null,
  fingerprint text not null,
  primary key (workspace_id, imported_by, source),
  unique (workspace_id, fingerprint)
);
alter table team_private.backup_imports enable row level security;
revoke all on table team_private.backup_imports from public, anon, authenticated;

create function team_private.backup_record_id(target uuid, source text, entity text, local_id bigint)
returns uuid language sql stable set search_path = ''
as $$
  select md5(jsonb_build_array(target, auth.uid(), source, entity, local_id)::text)::uuid;
$$;
revoke all on function team_private.backup_record_id(uuid, text, text, bigint) from public;

create function public.team_import_backup(target_workspace uuid, source_label text, backup jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
set timezone = 'Europe/Istanbul'
as $$
declare
  normalized_source text := lower(trim(source_label));
  backup_fingerprint text := md5(backup::text);
  added_contacts integer;
  added_events integer;
  added_tags integer;
  added_links integer;
  added_quotes integer;
  added_items integer;
  added_versions integer;
  renamed_quotes integer := 0;
  q record;
  quote_id uuid;
  quote_number text;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Backup import access denied' using errcode = '42501';
  end if;
  if normalized_source is null or length(normalized_source) not between 3 and 80
    or jsonb_typeof(backup) is distinct from 'object' then
    raise exception 'Invalid backup source' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_workspace::text, 0));
  if exists (select 1 from team_private.backup_imports b
    where b.workspace_id = target_workspace and b.fingerprint = backup_fingerprint) then
    return jsonb_build_object('already_imported', true);
  end if;
  if exists (select 1 from team_private.backup_imports b
    where b.workspace_id = target_workspace and b.imported_by = auth.uid() and b.source = normalized_source) then
    raise exception 'This source has already been imported with different data' using errcode = '22023';
  end if;

  insert into public.team_contacts
    (workspace_id, id, name, company, email, phone, channel, note, last_contact_at,
     next_step_at, next_step_note, archived, created_at, updated_at)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'contact', c.id),
    c.name, c.company, c.email, c.phone, c.channel, c.note,
    nullif(c.last_contact_at, '')::timestamptz, nullif(c.next_step_at, '')::date,
    c.next_step_note, c.archived <> 0, c.created_at, c.updated_at
  from jsonb_to_recordset(backup->'contacts') as c(
    id bigint, name text, company text, email text, phone text, channel text, note text,
    last_contact_at text, next_step_at text, next_step_note text, archived integer,
    created_at timestamptz, updated_at timestamptz
  ) on conflict (workspace_id, id) do nothing;
  get diagnostics added_contacts = row_count;

  insert into public.team_contact_events (workspace_id, id, contact_id, at, kind, note)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'event', e.id),
    team_private.backup_record_id(target_workspace, normalized_source, 'contact', e.contact_id), e.at, e.kind, e.note
  from jsonb_to_recordset(backup->'contact_events') as e(id bigint, contact_id bigint, at timestamptz, kind text, note text)
  on conflict (workspace_id, id) do nothing;
  get diagnostics added_events = row_count;

  insert into public.team_contact_tags (workspace_id, contact_id, tag)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'contact', t.contact_id), t.tag
  from jsonb_to_recordset(backup->'contact_tags') as t(contact_id bigint, tag text)
  on conflict (workspace_id, contact_id, tag) do nothing;
  get diagnostics added_tags = row_count;

  insert into public.team_contact_products (workspace_id, contact_id, sku, at)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'contact', p.contact_id), p.sku, p.at
  from jsonb_to_recordset(backup->'contact_products') as p(contact_id bigint, sku text, at timestamptz)
  on conflict (workspace_id, contact_id, sku) do nothing;
  get diagnostics added_links = row_count;

  added_quotes := 0;
  for q in select * from jsonb_to_recordset(backup->'quotes') as offers(
    id bigint, no text, contact_id bigint, status text, currency text, fx_rate numeric,
    fx_date text, valid_until text, note text, created_at timestamptz, updated_at timestamptz,
    sent_at text, closed_at text, close_reason text
  ) order by id loop
    quote_id := team_private.backup_record_id(target_workspace, normalized_source, 'quote', q.id);
    if exists (select 1 from public.team_quotes where workspace_id = target_workspace and id = quote_id) then
      continue;
    end if;
    quote_number := q.no;
    if exists (select 1 from public.team_quotes where workspace_id = target_workspace and no = quote_number) then
      quote_number := q.no || ' [' || quote_id::text || ']';
      renamed_quotes := renamed_quotes + 1;
    end if;
    insert into public.team_quotes
      (workspace_id, id, no, contact_id, status, currency, fx_rate, fx_date, valid_until,
       note, created_at, updated_at, sent_at, closed_at, close_reason)
    values (target_workspace, quote_id, quote_number,
      case when q.contact_id is not null
        then team_private.backup_record_id(target_workspace, normalized_source, 'contact', q.contact_id) end,
      q.status, q.currency, q.fx_rate, nullif(q.fx_date, '')::date, nullif(q.valid_until, '')::date, q.note,
      q.created_at, q.updated_at, nullif(q.sent_at, '')::timestamptz, nullif(q.closed_at, '')::timestamptz, q.close_reason);
    added_quotes := added_quotes + 1;
  end loop;

  insert into public.team_quote_items (workspace_id, id, quote_id, sku, name, qty, unit_price, tax_rate, cost, sort)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'quote_item', i.id),
    team_private.backup_record_id(target_workspace, normalized_source, 'quote', i.quote_id),
    i.sku, i.name, i.qty, i.unit_price, i.tax_rate, i.cost, i.sort
  from jsonb_to_recordset(backup->'quote_items') as i(
    id bigint, quote_id bigint, sku text, name text, qty numeric, unit_price numeric, tax_rate numeric, cost numeric, sort integer
  ) on conflict (workspace_id, id) do nothing;
  get diagnostics added_items = row_count;

  insert into public.team_quote_versions (workspace_id, id, quote_id, version, snapshot_json, at)
  select target_workspace, team_private.backup_record_id(target_workspace, normalized_source, 'quote_version', v.id),
    team_private.backup_record_id(target_workspace, normalized_source, 'quote', v.quote_id),
    v.version, case when snapshot.body ? 'quote' then snapshot.body
      else jsonb_build_object('quote', snapshot.body - 'items', 'items', coalesce(snapshot.body->'items', '[]'::jsonb)) end, v.at
  from jsonb_to_recordset(backup->'quote_versions') as v(id bigint, quote_id bigint, version integer, snapshot_json jsonb, at timestamptz)
  cross join lateral (select case when jsonb_typeof(v.snapshot_json) = 'string'
    then (v.snapshot_json #>> '{}')::jsonb else v.snapshot_json end as body) snapshot
  on conflict (workspace_id, id) do nothing;
  get diagnostics added_versions = row_count;

  insert into team_private.backup_imports (workspace_id, imported_by, source, fingerprint)
  values (target_workspace, auth.uid(), normalized_source, backup_fingerprint);

  return jsonb_build_object(
    'contacts', added_contacts, 'contact_events', added_events, 'contact_tags', added_tags,
    'contact_products', added_links, 'quotes', added_quotes, 'quote_items', added_items,
    'quote_versions', added_versions, 'renamed_quotes', renamed_quotes
  );
end;
$$;

revoke all on function public.team_import_backup(uuid, text, jsonb) from public, anon;
grant execute on function public.team_import_backup(uuid, text, jsonb) to authenticated;

