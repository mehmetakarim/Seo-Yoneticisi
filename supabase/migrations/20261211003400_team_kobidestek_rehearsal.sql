-- Reserved for the KOBİ Destek cutover. This file is tested locally before deployment.
create table team_private.kobidestek_import_state (
  workspace_id uuid primary key references public.workspaces(id),
  revision integer not null,
  source_snapshot jsonb not null,
  projection jsonb not null
);

create table team_private.kobidestek_import_records (
  workspace_id uuid not null references public.workspaces(id),
  kind text not null check (kind in ('customer', 'offer')),
  source_id text not null,
  target_id uuid not null,
  revision integer not null,
  document jsonb not null,
  primary key (workspace_id, kind, source_id),
  unique (workspace_id, target_id)
);

alter table team_private.kobidestek_import_state enable row level security;
alter table team_private.kobidestek_import_records enable row level security;
revoke all on team_private.kobidestek_import_state, team_private.kobidestek_import_records from public, anon, authenticated;

create function team_private.kobidestek_target_id(workspace uuid, kind text, source_id text)
returns uuid language sql immutable strict set search_path = '' as $$
  select md5(jsonb_build_array(workspace, 'kobidestek', kind, source_id)::text)::uuid
$$;

create function team_private.require_kobidestek_owner(target_workspace uuid)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = (select auth.uid()) and m.role = 'owner'
  ) then
    raise exception 'KOBI Destek import requires a workspace owner' using errcode = '42501';
  end if;
end
$$;

create function public.team_kobidestek_import_state(target_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform team_private.require_kobidestek_owner(target_workspace);
  return coalesce((
    select jsonb_build_object('revision',s.revision,'source',s.source_snapshot)
    from team_private.kobidestek_import_state s where s.workspace_id = target_workspace
  ), jsonb_build_object('revision',0,'source',null));
end
$$;

create function public.team_apply_kobidestek_batch(
  target_workspace uuid, expected_revision integer, snapshot jsonb, prepared jsonb
)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'Europe/Istanbul' as $$
declare
  previous team_private.kobidestek_import_state;
  receipt team_private.kobidestek_import_records;
  entry jsonb;
  source_key text;
  identifier uuid;
  contact_identifier uuid;
  next_revision integer;
  quote_number text;
  changed_customers integer := 0;
  changed_offers integer := 0;
  changed_lines integer := 0;
  number_collisions jsonb := '[]'::jsonb;
  linked_count integer;
begin
  perform team_private.require_kobidestek_owner(target_workspace);
  if expected_revision is null or expected_revision < 0
    or jsonb_typeof(snapshot) is distinct from 'object'
    or jsonb_typeof(snapshot->'customers') is distinct from 'array'
    or jsonb_typeof(snapshot->'offers') is distinct from 'array'
    or jsonb_typeof(snapshot->'lines') is distinct from 'array'
    or jsonb_typeof(prepared->'customers') is distinct from 'array'
    or jsonb_typeof(prepared->'offers') is distinct from 'array' then
    raise exception 'Invalid snapshot' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_workspace::text, 0));
  select * into previous from team_private.kobidestek_import_state where workspace_id = target_workspace;
  if previous.source_snapshot = snapshot and previous.projection = prepared then
    return jsonb_build_object('revision',previous.revision,'customers',0,'offers',0,'lines',0,'unchanged',true);
  end if;
  if expected_revision <> coalesce(previous.revision,0) then
    raise exception 'Refresh the source preview before applying changes' using errcode = 'PT409';
  end if;

  for entry in select value from jsonb_array_elements(prepared->'customers') loop
    source_key := entry->>'id';
    if coalesce(source_key,'') !~ '^[1-9][0-9]*$' or entry#>>'{legacy,id}' is distinct from source_key then
      raise exception 'Invalid customer source identifier' using errcode = '22023';
    end if;
    select * into receipt from team_private.kobidestek_import_records
      where workspace_id=target_workspace and kind='customer' and source_id=source_key;
    if receipt.document = entry then continue; end if;
    identifier := team_private.kobidestek_target_id(target_workspace,'customer',source_key);
    if receipt.target_id is null then
      insert into public.team_contacts (workspace_id,id,name,company,email,phone,created_at,archived,sales_profile,kobidestek_legacy)
      values (target_workspace,identifier,entry->>'name',entry->>'company',entry->>'email',entry->>'phone',
        (entry->>'created_at')::timestamptz,(entry->>'archived')::boolean,entry->'sales_profile',entry->'legacy')
      returning revision into next_revision;
    else
      update public.team_contacts c set name=entry->>'name', company=entry->>'company', email=entry->>'email',
        phone=entry->>'phone', created_at=(entry->>'created_at')::timestamptz, archived=(entry->>'archived')::boolean,
        sales_profile=entry->'sales_profile', kobidestek_legacy=entry->'legacy', revision=c.revision+1
      where c.workspace_id=target_workspace and c.id=identifier and c.revision=receipt.revision
      returning c.revision into next_revision;
      if not found then raise exception 'Contact changed in destination: %',source_key using errcode='PT409'; end if;
    end if;
    insert into team_private.kobidestek_import_records values (target_workspace,'customer',source_key,identifier,next_revision,entry)
    on conflict (workspace_id,kind,source_id) do update set revision=excluded.revision,document=excluded.document;
    changed_customers := changed_customers+1;
  end loop;

  for entry in select value from jsonb_array_elements(prepared->'offers') loop
    source_key := entry->>'id';
    if coalesce(source_key,'') !~ '^[1-9][0-9]*$' or entry#>>'{legacy,id}' is distinct from source_key
      or entry#>>'{legacy,original_no}' is distinct from entry->>'no'
      or entry->>'status' not in ('sent','won') or entry->>'status' is null
      or jsonb_typeof(entry->'items') is distinct from 'array' then
      raise exception 'Invalid offer source data' using errcode = '22023';
    end if;
    select * into receipt from team_private.kobidestek_import_records
      where workspace_id=target_workspace and kind='offer' and source_id=source_key;
    if receipt.document = entry then continue; end if;
    identifier := team_private.kobidestek_target_id(target_workspace,'offer',source_key);
    contact_identifier := team_private.kobidestek_target_id(target_workspace,'customer',entry->>'customer_id');
    quote_number := entry->>'no';
    if exists (select 1 from public.team_quotes q where q.workspace_id=target_workspace and q.no=quote_number and q.id<>identifier) then
      number_collisions := number_collisions || jsonb_build_array(quote_number);
      quote_number := quote_number || ' [KOBI ' || source_key || ': ' || identifier::text || ']';
    end if;
    if receipt.target_id is null then
      insert into public.team_quotes (workspace_id,id,no,contact_id,status,currency,created_at,note,sales_context,kobidestek_legacy)
      values (target_workspace,identifier,quote_number,contact_identifier,entry->>'status',entry->>'currency',
        (entry->>'created_at')::timestamptz,entry->>'note',entry->'sales_context',entry->'legacy')
      returning revision into next_revision;
    else
      update public.team_quotes q set no=quote_number, contact_id=contact_identifier,status=entry->>'status',
        currency=entry->>'currency',created_at=(entry->>'created_at')::timestamptz,note=entry->>'note',
        sales_context=entry->'sales_context',kobidestek_legacy=entry->'legacy',revision=q.revision+1
      where q.workspace_id=target_workspace and q.id=identifier and q.revision=receipt.revision and q.deleted_at is null
      returning q.revision into next_revision;
      if not found then raise exception 'Offer changed in destination: %',source_key using errcode='PT409'; end if;
      delete from public.team_quote_items where workspace_id=target_workspace and quote_id=identifier;
    end if;
    insert into public.team_quote_items (workspace_id,quote_id,id,sku,name,qty,unit_price,tax_rate,cost,sort)
    select target_workspace, identifier,
      team_private.kobidestek_target_id(target_workspace,'item',entry->>'id' || '/' || (line.value->>'id')),
      line.value->>'sku',line.value->>'name',(line.value->>'qty')::numeric,(line.value->>'unit_price')::numeric,
      (line.value->>'tax_rate')::numeric,null,(line.ordinality-1)::integer
    from jsonb_array_elements(entry->'items') with ordinality as line(value,ordinality);
    get diagnostics linked_count = row_count;
    changed_lines := changed_lines+linked_count;
    insert into team_private.kobidestek_import_records values (target_workspace,'offer',source_key,identifier,next_revision,entry)
    on conflict (workspace_id,kind,source_id) do update set revision=excluded.revision,document=excluded.document;
    changed_offers := changed_offers+1;
  end loop;

  insert into team_private.kobidestek_import_state values (target_workspace,expected_revision+1,snapshot,prepared)
  on conflict (workspace_id) do update set revision=excluded.revision,source_snapshot=excluded.source_snapshot,projection=excluded.projection;
  return jsonb_build_object('revision',expected_revision+1,'customers',changed_customers,
    'offers',changed_offers,'lines',changed_lines,'number_collisions',number_collisions,'unchanged',false);
end
$$;

revoke execute on function team_private.require_kobidestek_owner(uuid),
  team_private.kobidestek_target_id(uuid,text,text) from public, anon, authenticated;
revoke execute on function public.team_kobidestek_import_state(uuid),
  public.team_apply_kobidestek_batch(uuid,integer,jsonb,jsonb) from public, anon;
grant execute on function public.team_kobidestek_import_state(uuid),
  public.team_apply_kobidestek_batch(uuid,integer,jsonb,jsonb) to authenticated;

-- Imported historical statuses have no sent_at. A historical correction
-- back to 'sent' must not create a present-day contact activity.
drop trigger team_quotes_sent_contact_activity on public.team_quotes;
create trigger team_quotes_sent_contact_activity
after update of status on public.team_quotes
for each row when (old.status is distinct from new.status and new.status = 'sent'
  and new.contact_id is not null and new.sent_at is not null)
execute function team_private.record_team_quote_sent_contact();
