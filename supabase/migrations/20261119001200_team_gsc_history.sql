create table public.team_gsc_snapshots (
  workspace_id uuid not null references public.workspaces(id),
  window_start date not null,
  window_end date not null check (window_end >= window_start),
  captured_at timestamp not null,
  source text not null,
  row_count integer not null check (row_count >= 0),
  clicks double precision not null check (clicks >= 0),
  impressions double precision not null check (impressions >= 0),
  primary key (workspace_id, window_start, window_end)
);

create table public.team_gsc_page_rows (
  workspace_id uuid not null,
  window_start date not null,
  window_end date not null,
  url text not null,
  sku text,
  clicks double precision not null check (clicks >= 0),
  impressions double precision not null check (impressions >= 0),
  position double precision not null check (position >= 0),
  primary key (workspace_id, window_start, window_end, url),
  foreign key (workspace_id, window_start, window_end)
    references public.team_gsc_snapshots(workspace_id, window_start, window_end)
);
create index team_gsc_page_rows_sku on public.team_gsc_page_rows(workspace_id, sku, window_end);

create table public.team_seo_work_events (
  workspace_id uuid not null references public.workspaces(id),
  event_key text not null,
  occurred_at timestamp not null,
  sku text,
  url text,
  kind text not null,
  reaches_store boolean not null,
  payload jsonb,
  primary key (workspace_id, event_key)
);
create index team_seo_work_events_sku on public.team_seo_work_events(workspace_id, sku, occurred_at desc);

alter table public.team_gsc_snapshots enable row level security;
alter table public.team_gsc_page_rows enable row level security;
alter table public.team_seo_work_events enable row level security;
revoke all on public.team_gsc_snapshots, public.team_gsc_page_rows, public.team_seo_work_events from public, anon, authenticated;
grant select on public.team_gsc_snapshots, public.team_gsc_page_rows, public.team_seo_work_events to authenticated;
create policy read_gsc_snapshots on public.team_gsc_snapshots for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_gsc_page_rows on public.team_gsc_page_rows for select to authenticated
  using (team_private.can_access(workspace_id, false));
create policy read_seo_work_events on public.team_seo_work_events for select to authenticated
  using (team_private.can_access(workspace_id, false));
