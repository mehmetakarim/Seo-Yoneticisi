begin;

create table public.team_member_status (
  workspace_id uuid not null,
  user_id uuid not null,
  status text not null default 'available' check (status in ('available', 'busy', 'in_meeting', 'on_break')),
  last_seen_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id)
    references public.workspace_members (workspace_id, user_id) on delete cascade
);

alter table public.team_member_status enable row level security;
revoke all on public.team_member_status from public, anon, authenticated, service_role;
grant select on public.team_member_status to authenticated;
create policy read_workspace_member_status on public.team_member_status
  for select to authenticated using (team_private.can_access(workspace_id, false));

create function public.team_touch_member_status(target_workspace uuid, next_status text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  saved jsonb;
begin
  if actor is null then
    raise exception 'Member status access denied' using errcode = '42501';
  end if;
  if target_workspace is null or next_status not in ('available', 'busy', 'in_meeting', 'on_break') then
    raise exception 'Invalid member status' using errcode = '22023';
  end if;

  -- Prevent removal of the membership during this change.
  perform 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = actor for key share;
  if not found then
    raise exception 'Member status access denied' using errcode = '42501';
  end if;

  -- Conflict evaluation uses the locked, current row. A heartbeat from a
  -- second device cannot reset the preference. Each write advances the clock,
  -- even when the current server timestamp ties or briefly shifts backward.
  insert into public.team_member_status as m (workspace_id, user_id, status)
  values (target_workspace, actor, coalesce(next_status, 'available'))
  on conflict (workspace_id, user_id) do update
    set status = coalesce(next_status, m.status),
        last_seen_at = greatest(m.last_seen_at + interval '1 microsecond', clock_timestamp())
    where (next_status is not null and next_status <> m.status)
       or m.last_seen_at <= clock_timestamp() - interval '30 seconds'
  returning to_jsonb(m) into saved;

  if not found then
    select to_jsonb(m) into saved from public.team_member_status m
      where m.workspace_id = target_workspace and m.user_id = actor;
  end if;
  return saved;
end;
$$;

revoke all on function public.team_touch_member_status(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.team_touch_member_status(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.team_member_status;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
