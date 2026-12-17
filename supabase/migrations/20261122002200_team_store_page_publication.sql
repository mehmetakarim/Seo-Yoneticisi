begin;

create function public.team_confirm_ideasoft_page_publication(
  target_workspace uuid, target_actor uuid, target_kind text, target_id bigint,
  confirmed_facts jsonb, confirmed_at timestamptz, track_seo boolean
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  result integer;
  published_at timestamp := confirmed_at at time zone 'UTC';
  publication_key text;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'Store publication is server-only' using errcode = '42501';
  end if;
  if track_seo is distinct from false or confirmed_facts->'status' is distinct from '1'::jsonb then
    raise exception 'Invalid IdeaSoft publication confirmation' using errcode = '22023';
  end if;

  result := public.team_confirm_ideasoft_page(target_workspace, target_actor, target_kind, target_id,
    confirmed_facts, confirmed_at, false);
  publication_key := 'ideasoft-page-publish:' || target_kind || ':' || target_id::text;
  insert into public.team_seo_work_events (workspace_id, event_key, occurred_at, sku, url, kind, reaches_store, payload)
  values (target_workspace, publication_key, published_at, null, null, 'store_page_publish', true,
    jsonb_build_object('kind', target_kind, 'id', target_id, 'slug', confirmed_facts->>'slug'))
  on conflict (workspace_id, event_key) do nothing;

  if found then
    update public.team_store_pages p
    set details = p.details || jsonb_build_object('published_at', to_char(published_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    where p.workspace_id = target_workspace and p.kind = target_kind and p.remote_id = target_id;
  end if;
  return result;
end;
$$;
revoke all on function public.team_confirm_ideasoft_page_publication(uuid,uuid,text,bigint,jsonb,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.team_confirm_ideasoft_page_publication(uuid,uuid,text,bigint,jsonb,timestamptz,boolean) to service_role;

create or replace function public.team_gsc_outcome_inputs(target_workspace uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with snapshots as materialized (
    select row_number() over (order by window_start, window_end) as id,
           window_start, window_end, to_char(captured_at, 'YYYY-MM-DD"T"HH24:MI:SS') as captured_at,
           row_count as rows, clicks, impressions
    from public.team_gsc_snapshots where workspace_id = target_workspace
  ), source_events as materialized (
    select row_number() over (order by occurred_at, event_key) as id, e.*
    from public.team_seo_work_events e where e.workspace_id = target_workspace
  ), unresolved_paths as (
    select e.id, e.occurred_at::date as event_day, case e.payload->>'kind'
      when 'category' then '/kategori/' || (e.payload->>'slug')
      when 'brand' then '/marka/' || (e.payload->>'slug')
      when 'blog' then '/blog/icerik/' || (e.payload->>'slug')
    end as path
    from source_events e
    where e.url is null and e.reaches_store and e.kind in ('store_page_push', 'store_page_publish')
      and nullif(trim(e.payload->>'slug'), '') is not null
  ), matched_urls as (
    select u.id, min(p.url) as url
    from unresolved_paths u join public.team_gsc_page_rows p
      on p.workspace_id = target_workspace and p.window_end >= u.event_day
      and rtrim(substring(p.url from '^https?://[^/?#]+(/[^?#]+)$'), '/') = u.path
    group by u.id having count(distinct p.url) = 1
  ), events as materialized (
    select e.id, to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS') as at, e.sku,
      coalesce(e.url, matched_urls.url) as url, e.kind, e.reaches_store
    from source_events e left join matched_urls using (id)
  ), page_rows as (
    select s.id as snapshot_id, p.url, p.clicks, p.impressions, p.position
    from public.team_gsc_page_rows p join snapshots s using (window_start, window_end)
    where p.workspace_id = target_workspace
      and exists (select 1 from events e where e.reaches_store and e.url = p.url)
  )
  select case when team_private.can_access(target_workspace, false) then jsonb_build_object(
    'snapshots', coalesce((select jsonb_agg(s) from snapshots s), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(e) from events e), '[]'::jsonb),
    'page_rows', coalesce((select jsonb_agg(p) from page_rows p), '[]'::jsonb)
  ) end;
$$;

notify pgrst, 'reload schema';
commit;
