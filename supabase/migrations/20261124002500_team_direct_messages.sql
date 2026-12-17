begin;

create table public.team_direct_messages (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id),
  sender_id uuid not null,
  recipient_id uuid not null,
  body text not null check (
    length(body) between 1 and 2000
    and body = regexp_replace(body, '^[[:space:]]+|[[:space:]]+$', '', 'g')
  ),
  created_at timestamptz not null default clock_timestamp(),
  check (sender_id <> recipient_id)
);
create index team_direct_messages_by_sender on public.team_direct_messages
  (workspace_id, sender_id, recipient_id, created_at desc, id desc);
create index team_direct_messages_by_recipient on public.team_direct_messages
  (workspace_id, recipient_id, sender_id, created_at desc, id desc);

alter table public.team_direct_messages enable row level security;
revoke all on public.team_direct_messages from public, anon, authenticated, service_role;
grant select on public.team_direct_messages to authenticated;
create policy read_participant_direct_messages on public.team_direct_messages
  for select to authenticated using (
    (select auth.uid()) in (sender_id, recipient_id)
    and team_private.can_access(workspace_id, false)
  );

create function public.team_chat_members(target_workspace uuid)
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = ''
as $$
  select u.id, left(coalesce(
    nullif(btrim(u.raw_user_meta_data->>'display_name'), ''),
    nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(u.email, '@', 1), ''),
    'Üye ' || left(u.id::text, 8)
  ), 80) as display_name
  from public.workspace_members m
  join auth.users u on u.id = m.user_id
  where m.workspace_id = target_workspace and team_private.can_access(target_workspace, false)
  order by display_name, u.id;
$$;

create function public.team_send_direct_message(
  target_workspace uuid, target_recipient uuid, message_id uuid, message_body text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_body text := regexp_replace(message_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  member_count integer;
  saved jsonb;
begin
  if actor_id is null then
    raise exception 'Direct message access denied' using errcode = '42501';
  end if;
  if target_workspace is null or target_recipient is null or target_recipient = actor_id
    or message_id is null or clean_body is null or length(clean_body) not between 1 and 2000 then
    raise exception 'Invalid direct message' using errcode = '22023';
  end if;

  -- Membership stays valid until commit, while member removal does not erase past messages.
  perform 1 from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id in (actor_id, target_recipient)
  order by m.user_id for key share;
  get diagnostics member_count = row_count;
  if member_count <> 2 then
    raise exception 'Direct message access denied' using errcode = '42501';
  end if;

  insert into public.team_direct_messages as d (id, workspace_id, sender_id, recipient_id, body)
  values (message_id, target_workspace, actor_id, target_recipient, clean_body)
  on conflict (id) do nothing returning to_jsonb(d) into saved;
  if found then return saved; end if;

  select to_jsonb(d) into saved from public.team_direct_messages d
  where d.id = message_id and d.workspace_id = target_workspace
    and d.sender_id = actor_id and d.recipient_id = target_recipient and d.body = clean_body;
  if not found then
    raise exception 'Direct message conflict' using errcode = 'PT409';
  end if;
  return saved;
end;
$$;

revoke all on function public.team_chat_members(uuid) from public, anon, authenticated;
revoke all on function public.team_send_direct_message(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.team_chat_members(uuid) to authenticated;
grant execute on function public.team_send_direct_message(uuid,uuid,uuid,text) to authenticated;

create function team_private.can_use_presence_topic(topic_name text, needs_own boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members actor
    join public.workspace_members subject on subject.workspace_id = actor.workspace_id
    where actor.user_id = (select auth.uid())
      and (not needs_own or subject.user_id = actor.user_id)
      and topic_name = 'team-presence:' || actor.workspace_id::text || ':' || subject.user_id::text
  );
$$;
revoke all on function team_private.can_use_presence_topic(text,boolean) from public, anon, authenticated;
grant execute on function team_private.can_use_presence_topic(text,boolean) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    create policy read_workspace_member_presence on realtime.messages
      for select to authenticated using (
        extension = 'presence' and topic = (select realtime.topic())
        and team_private.can_use_presence_topic((select realtime.topic()), false)
      );
    create policy track_own_workspace_presence on realtime.messages
      for insert to authenticated with check (
        extension = 'presence' and topic = (select realtime.topic())
        and team_private.can_use_presence_topic((select realtime.topic()), true)
      );
  end if;
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.team_direct_messages;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
