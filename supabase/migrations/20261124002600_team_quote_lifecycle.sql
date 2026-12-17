begin;

alter table public.team_quotes add column deleted_at timestamptz;

create index team_quotes_trash_recent on public.team_quotes (workspace_id, deleted_at desc, id)
where deleted_at is not null;

create table public.team_quote_trash_state (
  workspace_id uuid not null,
  quote_id uuid not null,
  revision integer not null,
  trashed boolean not null,
  primary key (workspace_id, quote_id),
  foreign key (workspace_id, quote_id) references public.team_quotes(workspace_id, id) on delete cascade
);
alter table public.team_quote_trash_state enable row level security;
revoke all on public.team_quote_trash_state from public, anon, authenticated;
grant select on public.team_quote_trash_state to authenticated;
create policy team_quote_trash_state_read on public.team_quote_trash_state for select to authenticated
  using (team_private.can_access(workspace_id, false));
alter publication supabase_realtime add table public.team_quote_trash_state;

alter policy read_team_records on public.team_quotes
  using (deleted_at is null and team_private.can_access(workspace_id, false));
alter policy read_team_records on public.team_quote_items
  using (exists (select 1 from public.team_quotes q
    where q.workspace_id = team_quote_items.workspace_id and q.id = team_quote_items.quote_id));
alter policy read_team_records on public.team_quote_versions
  using (exists (select 1 from public.team_quotes q
    where q.workspace_id = team_quote_versions.workspace_id and q.id = team_quote_versions.quote_id));
alter policy insert_draft_quote on public.team_quotes with check (
  deleted_at is null and status = 'draft' and sent_at is null and closed_at is null
  and team_private.can_access(workspace_id, true)
);
alter policy update_draft_quote on public.team_quotes
  using (deleted_at is null and status = 'draft' and team_private.can_access(workspace_id, true))
  with check (deleted_at is null and status = 'draft' and team_private.can_access(workspace_id, true));

-- Guard older definer RPCs as well as future writers. Only a restore can update a quote in the trash.
create function team_private.guard_trashed_quote_update()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is not null then
    raise exception 'The quote is in the trash' using errcode = 'PT409';
  end if;
  return new;
end;
$$;
revoke all on function team_private.guard_trashed_quote_update() from public, anon, authenticated;

create trigger team_quotes_guard_trash before update on public.team_quotes
for each row execute function team_private.guard_trashed_quote_update();

-- The ordinary quote row is hidden by RLS once trashed, so publish only its visibility state.
create function team_private.record_quote_trash_state()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.team_quote_trash_state (workspace_id, quote_id, revision, trashed)
  values (new.workspace_id, new.id, new.revision, new.deleted_at is not null)
  on conflict (workspace_id, quote_id) do update set revision = excluded.revision, trashed = excluded.trashed;
  return null;
end;
$$;
revoke all on function team_private.record_quote_trash_state() from public, anon, authenticated;
create trigger team_quotes_trash_state after update of deleted_at on public.team_quotes
for each row when (old.deleted_at is distinct from new.deleted_at)
execute function team_private.record_quote_trash_state();

create function public.team_quote_trash(target_workspace uuid)
returns table (id uuid, no text, status text, currency text, deleted_at timestamptz, revision integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote trash access denied' using errcode = '42501';
  end if;
  return query select q.id, q.no, q.status, q.currency, q.deleted_at, q.revision
  from public.team_quotes q
  where q.workspace_id = target_workspace and q.deleted_at is not null
  order by q.deleted_at desc, q.id;
end;
$$;

create function public.team_quote_lifecycle(
  target_workspace uuid, target_quote uuid, expected_revision integer, action text
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  current_quote public.team_quotes;
  saved_revision integer;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  if action is null or action not in ('revise', 'trash', 'restore') then
    raise exception 'Unknown quote lifecycle action' using errcode = '22023';
  end if;
  select * into current_quote from public.team_quotes q
  where q.workspace_id = target_workspace and q.id = target_quote and q.revision = expected_revision
  for update;
  if not found or ((action = 'restore') <> (current_quote.deleted_at is not null)) then
    raise exception 'Quote revision or trash state changed' using errcode = 'PT409';
  end if;

  if action = 'revise' then
    if current_quote.status = 'sent' then
      perform public.team_transition_quote(target_workspace, target_quote, expected_revision, 'draft', '');
      return expected_revision + 1;
    end if;
    if current_quote.status not in ('won', 'lost', 'expired') then
      raise exception 'Only sent or closed quotes can be revised' using errcode = '22023';
    end if;
    update public.team_quotes q set status = 'draft', closed_at = null, close_reason = '', revision = q.revision + 1
    where q.workspace_id = target_workspace and q.id = target_quote returning q.revision into saved_revision;
  else
    update public.team_quotes q set deleted_at = case when action = 'trash' then now() else null end,
      revision = q.revision + 1
    where q.workspace_id = target_workspace and q.id = target_quote returning q.revision into saved_revision;
  end if;
  return saved_revision;
end;
$$;

revoke all on function public.team_quote_trash(uuid) from public, anon;
revoke all on function public.team_quote_lifecycle(uuid, uuid, integer, text) from public, anon;
grant execute on function public.team_quote_trash(uuid) to authenticated;
grant execute on function public.team_quote_lifecycle(uuid, uuid, integer, text) to authenticated;

notify pgrst, 'reload schema';

commit;
