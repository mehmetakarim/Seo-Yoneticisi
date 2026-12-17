create table public.team_gsc_reports (
  workspace_id uuid primary key references public.workspaces(id),
  analyzed_at timestamp not null,
  report jsonb not null check (jsonb_typeof(report) = 'object')
);
alter table public.team_gsc_reports enable row level security;
revoke all on public.team_gsc_reports from public, anon, authenticated;
grant select on public.team_gsc_reports to authenticated;
create policy read_gsc_report on public.team_gsc_reports for select to authenticated
  using (team_private.can_access(workspace_id, false));

create function public.team_save_gsc_report(target_workspace uuid, analysis jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare measured_at timestamp;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'GSC report write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(analysis) is distinct from 'object' or pg_column_size(analysis) > 8000000
    or jsonb_typeof(analysis->'opportunities') is distinct from 'array'
    or jsonb_typeof(analysis->'invisible') is distinct from 'array'
    or jsonb_typeof(analysis->'eol') is distinct from 'array'
    or jsonb_typeof(analysis->'striking') is distinct from 'array'
    or jsonb_typeof(analysis->'cannibalization') is distinct from 'array'
    or jsonb_typeof(analysis->'decay') is distinct from 'array'
    or jsonb_typeof(analysis->'content_gaps') is distinct from 'array'
    or jsonb_typeof(analysis->'navigational') is distinct from 'array' then
    raise exception 'Invalid GSC report' using errcode = '22023';
  end if;
  measured_at := (analysis->>'analyzed_at')::timestamp;
  if measured_at is null or measured_at > (now() at time zone 'UTC') + interval '1 day' then
    raise exception 'Invalid GSC report date' using errcode = '22023';
  end if;
  insert into public.team_gsc_reports(workspace_id, analyzed_at, report)
  values (target_workspace, measured_at, analysis)
  on conflict (workspace_id) do update set analyzed_at = excluded.analyzed_at, report = excluded.report
  where team_gsc_reports.analyzed_at < excluded.analyzed_at;
  return found;
end;
$$;

revoke all on function public.team_save_gsc_report(uuid,jsonb) from public, anon;
grant execute on function public.team_save_gsc_report(uuid,jsonb) to authenticated;
