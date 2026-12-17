create function public.team_sync_gsc_snapshot(target_workspace uuid, snapshot jsonb, page_rows jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  first_day date := (snapshot->>'window_start')::date;
  last_day date := (snapshot->>'window_end')::date;
  total_rows integer;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'GSC measurement write access denied' using errcode = '42501';
  end if;
  if first_day is null or last_day is null or first_day > last_day
     or jsonb_typeof(page_rows) is distinct from 'array' then
    raise exception 'Invalid GSC measurement window' using errcode = '22023';
  end if;
  total_rows := jsonb_array_length(page_rows);
  if total_rows > 25000 or total_rows is distinct from (snapshot->>'row_count')::integer then
    raise exception 'Invalid GSC page count' using errcode = '22023';
  end if;

  insert into public.team_gsc_snapshots
    (workspace_id, window_start, window_end, captured_at, source, row_count, clicks, impressions)
  values (target_workspace, first_day, last_day, (snapshot->>'captured_at')::timestamp, 'gsc', total_rows, 0, 0)
  on conflict (workspace_id, window_start, window_end) do nothing;
  if not found then return false; end if;

  insert into public.team_gsc_page_rows
    (workspace_id, window_start, window_end, url, sku, clicks, impressions, position)
  select target_workspace, first_day, last_day, row.url, row.sku, row.clicks, row.impressions, row.position
  from jsonb_to_recordset(page_rows) as row(url text, sku text, clicks double precision,
    impressions double precision, position double precision);

  update public.team_gsc_snapshots s
  set clicks = totals.clicks, impressions = totals.impressions
  from (
    select coalesce(sum(p.clicks), 0) as clicks, coalesce(sum(p.impressions), 0) as impressions
    from public.team_gsc_page_rows p
    where p.workspace_id = target_workspace and p.window_start = first_day and p.window_end = last_day
  ) totals
  where s.workspace_id = target_workspace and s.window_start = first_day and s.window_end = last_day;
  return true;
end;
$$;

revoke all on function public.team_sync_gsc_snapshot(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.team_sync_gsc_snapshot(uuid, jsonb, jsonb) to authenticated;
