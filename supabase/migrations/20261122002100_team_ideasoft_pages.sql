begin;

alter table public.team_store_pages add column merchant_observed_at timestamptz;

create function team_private.apply_store_page_facts(
  target_workspace uuid, target_kind text, target_id bigint, facts jsonb, observed_at timestamptz
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare result integer;
begin
  if target_workspace is null or target_kind is null or target_kind not in ('category', 'brand', 'blog')
    or target_id is null or target_id <= 0
    or jsonb_typeof(facts) is distinct from 'object' or facts = '{}'::jsonb or pg_column_size(facts) > 1000000
    or exists (select 1 from jsonb_each(facts) f where case
      when f.key = 'status' then f.value not in ('0'::jsonb, '1'::jsonb)
      when f.key = 'showcase_content' then jsonb_typeof(f.value) not in ('string', 'null')
      when f.key in ('slug','name','page_title','meta_description','meta_keywords','target_keyword','pushed_at') then jsonb_typeof(f.value) <> 'string'
      else true end) then
    raise exception 'Invalid store page facts' using errcode = '22023';
  end if;

  update public.team_store_pages p set details = p.details || facts, merchant_observed_at = observed_at
  where p.workspace_id = target_workspace and p.kind = target_kind and p.remote_id = target_id
    and (p.merchant_observed_at is null or p.merchant_observed_at < observed_at)
  returning p.revision into result;
  if found then return result; end if;

  select p.revision into result from public.team_store_pages p
  where p.workspace_id = target_workspace and p.kind = target_kind and p.remote_id = target_id;
  if found then return result; end if;

  if coalesce(trim(facts->>'name'), '') = '' or not (facts ? 'slug') or not (facts ? 'status') then
    raise exception 'Store page is missing' using errcode = 'PT409';
  end if;
  insert into public.team_store_pages as p (workspace_id, kind, remote_id, details, merchant_observed_at)
  values (target_workspace, target_kind, target_id,
    '{"page_title":"","meta_description":"","meta_keywords":"","target_keyword":"","showcase_content":null,"draft_page_title":"","draft_meta_description":"","draft_target_keyword":"","draft_showcase":"","draft_model":"","draft_at":"","pushed_at":"","queries":[],"impressions":0,"clicks":0}'::jsonb || facts, observed_at)
  on conflict (workspace_id, kind, remote_id) do update
    set details = p.details || facts, merchant_observed_at = excluded.merchant_observed_at
    where p.merchant_observed_at is null or p.merchant_observed_at < excluded.merchant_observed_at
  returning revision into result;
  if found then return result; end if;

  select p.revision into result from public.team_store_pages p
  where p.workspace_id = target_workspace and p.kind = target_kind and p.remote_id = target_id;
  return result;
end;
$$;
revoke all on function team_private.apply_store_page_facts(uuid,text,bigint,jsonb,timestamptz) from public, anon, authenticated, service_role;

create or replace function public.team_record_store_page(
  target_workspace uuid, target_kind text, target_id bigint, facts jsonb
) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store page write access denied' using errcode = '42501';
  end if;
  return team_private.apply_store_page_facts(target_workspace, target_kind, target_id, facts, null);
end;
$$;

create function public.team_begin_store_inventory(target_workspace uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store inventory write access denied' using errcode = '42501';
  end if;
  return clock_timestamp();
end;
$$;
revoke all on function public.team_begin_store_inventory(uuid) from public, anon;
grant execute on function public.team_begin_store_inventory(uuid) to authenticated;

create function public.team_record_store_inventory_observed(target_workspace uuid, inventory jsonb, observed_at timestamptz)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare page record;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Store inventory write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(inventory) is distinct from 'array' or jsonb_array_length(inventory) > 5000
    or observed_at is null or not isfinite(observed_at) or observed_at > clock_timestamp() then
    raise exception 'Invalid store inventory observation' using errcode = '22023';
  end if;
  for page in select * from jsonb_to_recordset(inventory) as item(kind text, remote_id bigint, facts jsonb) order by kind, remote_id
  loop
    perform team_private.apply_store_page_facts(target_workspace, page.kind, page.remote_id, page.facts - 'pushed_at', observed_at);
  end loop;
  return jsonb_array_length(inventory);
end;
$$;
revoke all on function public.team_record_store_inventory_observed(uuid,jsonb,timestamptz) from public, anon;
grant execute on function public.team_record_store_inventory_observed(uuid,jsonb,timestamptz) to authenticated;

create function public.team_confirm_ideasoft_page(
  target_workspace uuid, target_actor uuid, target_kind text, target_id bigint,
  confirmed_facts jsonb, confirmed_at timestamptz, track_seo boolean
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  result integer;
  event_url text;
  slug text;
  suffix text;
  event_at timestamp := confirmed_at at time zone 'UTC';
  confirmation_key text;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'Store confirmation is server-only' using errcode = '42501';
  end if;
  perform 1 from public.workspace_members m where m.workspace_id = target_workspace and m.user_id = target_actor
    and m.role in ('owner', 'editor') for share;
  if not found then raise exception 'Store confirmation access denied' using errcode = '42501'; end if;
  if confirmed_at is null or not isfinite(confirmed_at) or confirmed_at > clock_timestamp() + interval '5 minutes'
    or confirmed_at < clock_timestamp() - interval '7 days' or track_seo is null
    or jsonb_typeof(confirmed_facts) is distinct from 'object' or confirmed_facts ? 'pushed_at'
    or coalesce(trim(confirmed_facts->>'name'), '') = '' or not (confirmed_facts ? 'slug') or not (confirmed_facts ? 'status') then
    raise exception 'Invalid IdeaSoft page confirmation' using errcode = '22023';
  end if;

  result := team_private.apply_store_page_facts(target_workspace, target_kind, target_id, confirmed_facts ||
    case when track_seo then jsonb_build_object('pushed_at', to_char(event_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
         else '{}'::jsonb end, confirmed_at);

  if track_seo and confirmed_facts->'status' = '1'::jsonb then
    slug := confirmed_facts->>'slug';
    suffix := (case target_kind when 'category' then '/kategori/' when 'brand' then '/marka/' else '/blog/icerik/' end) || slug;
    select case when count(distinct p.url) = 1 then min(p.url) end into event_url from public.team_gsc_page_rows p
    where p.workspace_id = target_workspace and slug <> ''
      and substring(p.url from '^https?://[^/?#]+(/[^?#]+)$') = suffix;
    confirmation_key := 'ideasoft-page:' || encode(sha256(convert_to(jsonb_build_array(target_kind, target_id, event_at, confirmed_facts)::text, 'UTF8')), 'hex');
    insert into public.team_seo_work_events (workspace_id, event_key, occurred_at, sku, url, kind, reaches_store, payload)
    values (target_workspace, confirmation_key, event_at, null, event_url, 'store_page_push', true,
      jsonb_build_object('kind', target_kind, 'id', target_id, 'slug', slug))
    on conflict (workspace_id, event_key) do nothing;
  end if;
  return result;
end;
$$;
revoke all on function public.team_confirm_ideasoft_page(uuid,uuid,text,bigint,jsonb,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.team_confirm_ideasoft_page(uuid,uuid,text,bigint,jsonb,timestamptz,boolean) to service_role;

create table team_private.ideasoft_page_create_claims (
  workspace_id uuid not null references public.workspaces(id),
  kind text not null check (kind in ('category', 'brand', 'blog')),
  identity_hash bytea not null,
  claim_id uuid not null,
  claimed_at timestamptz not null,
  primary key (workspace_id, kind, identity_hash)
);
alter table team_private.ideasoft_page_create_claims enable row level security;
revoke all on team_private.ideasoft_page_create_claims from public, anon, authenticated, service_role;

create function public.team_claim_ideasoft_page_create(
  target_workspace uuid, target_actor uuid, target_kind text, target_identity text, target_claim uuid, release boolean
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare identity_key bytea := sha256(convert_to(target_identity, 'UTF8'));
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'Store creation claim is server-only' using errcode = '42501';
  end if;
  if release then
    delete from team_private.ideasoft_page_create_claims c where c.workspace_id = target_workspace and c.kind = target_kind
      and c.identity_hash = identity_key and c.claim_id = target_claim;
    return found;
  end if;
  perform 1 from public.workspace_members m where m.workspace_id = target_workspace and m.user_id = target_actor
    and m.role in ('owner', 'editor') for share;
  if not found then raise exception 'Store creation access denied' using errcode = '42501'; end if;
  if target_claim is null or target_kind is null or target_identity is null or length(target_identity) not between 1 and 600 then
    raise exception 'Invalid store creation claim' using errcode = '22023';
  end if;
  insert into team_private.ideasoft_page_create_claims as c (workspace_id, kind, identity_hash, claim_id, claimed_at)
  values (target_workspace, target_kind, identity_key, target_claim, clock_timestamp())
  on conflict on constraint ideasoft_page_create_claims_pkey do update set claim_id = excluded.claim_id, claimed_at = excluded.claimed_at
  where c.claimed_at < clock_timestamp() - interval '10 minutes';
  return found;
end;
$$;
revoke all on function public.team_claim_ideasoft_page_create(uuid,uuid,text,text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.team_claim_ideasoft_page_create(uuid,uuid,text,text,uuid,boolean) to service_role;

alter publication supabase_realtime add table public.team_store_pages;

notify pgrst, 'reload schema';
commit;
