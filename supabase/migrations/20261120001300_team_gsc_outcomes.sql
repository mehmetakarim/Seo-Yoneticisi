create function public.team_gsc_outcome_inputs(target_workspace uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with snapshots as materialized (
    select row_number() over (order by window_start, window_end) as id,
           window_start, window_end, to_char(captured_at, 'YYYY-MM-DD"T"HH24:MI:SS') as captured_at,
           row_count as rows, clicks, impressions
    from public.team_gsc_snapshots where workspace_id = target_workspace
  ), events as materialized (
    select row_number() over (order by occurred_at, event_key) as id,
           to_char(occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS') as at, sku, url, kind, reaches_store
    from public.team_seo_work_events where workspace_id = target_workspace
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

revoke all on function public.team_gsc_outcome_inputs(uuid) from public, anon;
grant execute on function public.team_gsc_outcome_inputs(uuid) to authenticated;
