create table public.team_gsc_comparisons (
  workspace_id uuid not null references public.workspaces(id),
  sku text not null,
  query text not null check (length(query) between 1 and 1024),
  event_day date not null,
  measurement jsonb not null check (
    jsonb_typeof(measurement->'before') is not distinct from 'object'
    and jsonb_typeof(measurement->'after') is not distinct from 'object'
    and measurement->>'event_day' is not distinct from event_day::text
    and pg_column_size(measurement) <= 8192
  ),
  primary key (workspace_id, sku, query, event_day),
  foreign key (workspace_id, sku) references public.team_catalog(workspace_id, sku)
);

alter table public.team_gsc_comparisons enable row level security;
revoke all on public.team_gsc_comparisons from public, anon, authenticated;
grant select, insert on public.team_gsc_comparisons to authenticated;
create policy read_gsc_comparisons on public.team_gsc_comparisons for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy insert_gsc_comparisons on public.team_gsc_comparisons for insert to authenticated
  with check (team_private.can_access(workspace_id, true));
