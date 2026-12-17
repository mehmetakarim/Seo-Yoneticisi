begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'sender@example.test', '{"full_name":"  Gönderen  "}'),
  ('00000000-0000-0000-0000-0000000000d2', 'recipient@example.test', '{}'),
  ('00000000-0000-0000-0000-0000000000d3', null, '{}'),
  ('00000000-0000-0000-0000-0000000000d4', 'outsider@example.test', '{}');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-0000000000d1', 'Chat workspace fixture'),
  ('10000000-0000-0000-0000-0000000000d2', 'Other chat workspace fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'viewer'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', 'owner'),
  ('10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d3', 'editor'),
  ('10000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d4', 'owner');

do $$
begin
  if has_function_privilege('anon', 'public.team_chat_members(uuid)', 'execute')
    or has_function_privilege('anon', 'public.team_send_direct_message(uuid,uuid,uuid,text)', 'execute')
    or has_table_privilege('anon', 'public.team_direct_messages', 'select')
    or has_table_privilege('authenticated', 'public.team_direct_messages', 'insert,update,delete') then
    raise exception 'Unintended message or roster grants';
  end if;
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'team_direct_messages') then
    raise exception 'Message table was not added to Realtime';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000d1';
  other_ws uuid := '10000000-0000-0000-0000-0000000000d2';
  sender uuid := '00000000-0000-0000-0000-0000000000d1';
  recipient uuid := '00000000-0000-0000-0000-0000000000d2';
  peer uuid := '00000000-0000-0000-0000-0000000000d3';
  outsider uuid := '00000000-0000-0000-0000-0000000000d4';
  message uuid := '20000000-0000-0000-0000-0000000000d1';
  another uuid := '20000000-0000-0000-0000-0000000000d2';
  saved jsonb;
  invalid_body text;
  own_topic text := 'team-presence:' || ws || ':' || sender;
  recipient_topic text := 'team-presence:' || ws || ':' || recipient;
begin
  if (select count(*) from public.team_chat_members(ws)) <> 3
    or (select display_name from public.team_chat_members(ws) where user_id = sender) is distinct from 'Gönderen'
    or (select display_name from public.team_chat_members(ws) where user_id = recipient) is distinct from 'recipient'
    or (select display_name from public.team_chat_members(ws) where user_id = peer) is distinct from 'Üye 00000000'
    or exists (select 1 from public.team_chat_members(other_ws)) then
    raise exception 'Incorrect or unauthorized workspace roster';
  end if;

  saved := public.team_send_direct_message(ws, recipient, message, E'\t Merhaba \n');
  if saved->>'id' is distinct from message::text
    or saved->>'workspace_id' is distinct from ws::text
    or saved->>'sender_id' is distinct from sender::text
    or saved->>'recipient_id' is distinct from recipient::text
    or saved->>'body' is distinct from 'Merhaba'
    or saved->>'created_at' is null then
    raise exception 'Message was not normalized and bound to authenticated participants';
  end if;
  if saved is distinct from public.team_send_direct_message(ws, recipient, message, 'Merhaba')
    or (select count(*) from public.team_direct_messages where id = message) <> 1 then
    raise exception 'Matching replay did not return the original message';
  end if;
  begin
    perform public.team_send_direct_message(ws, recipient, message, 'Farklı');
    raise exception 'Modified body reused a message id';
  exception when sqlstate 'PT409' then
    if sqlerrm <> 'Direct message conflict' then raise; end if;
  end;
  begin
    perform public.team_send_direct_message(ws, peer, message, 'Merhaba');
    raise exception 'Other recipient reused a message id';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.team_send_direct_message(ws, outsider, another, 'Merhaba');
    raise exception 'Cross-workspace recipient accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_send_direct_message(other_ws, outsider, another, 'Merhaba');
    raise exception 'Cross-workspace sender accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_send_direct_message(ws, sender, another, 'Merhaba');
    raise exception 'A self-message was accepted';
  exception when invalid_parameter_value then null;
  end;
  foreach invalid_body in array array[null::text, E' \t\n ', repeat('x', 2001)] loop
    begin
      perform public.team_send_direct_message(ws, recipient, another, invalid_body);
      raise exception 'An invalid message body was accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    insert into public.team_direct_messages (id, workspace_id, sender_id, recipient_id, body)
    values (another, ws, peer, recipient, 'Forged sender');
    raise exception 'Direct table write accepted a forged sender';
  exception when insufficient_privilege then null;
  end;

  if not team_private.can_use_presence_topic(own_topic, true)
    or not team_private.can_use_presence_topic(recipient_topic, false)
    or team_private.can_use_presence_topic(recipient_topic, true)
    or team_private.can_use_presence_topic('team-presence:' || ws || ':' || outsider, false)
    or team_private.can_use_presence_topic('team-presence:' || other_ws || ':' || outsider, false)
    or team_private.can_use_presence_topic('team-presence:invalid:invalid', false)
    or team_private.can_use_presence_topic(own_topic || ':extra', false) then
    raise exception 'Unexpected Presence topic authorization';
  end if;

  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    perform set_config('realtime.topic', own_topic, true);
    insert into realtime.messages (topic, extension) values (own_topic, 'presence');
    if not exists (select 1 from realtime.messages where topic = own_topic and extension = 'presence') then
      raise exception 'Member could not read own Presence on the authorized topic';
    end if;
    begin
      insert into realtime.messages (topic, extension) values (recipient_topic, 'presence');
      raise exception 'Member could modify the Presence row of a different topic';
    exception when insufficient_privilege then null;
    end;
    perform set_config('realtime.topic', recipient_topic, true);
    begin
      insert into realtime.messages (topic, extension) values (recipient_topic, 'presence');
      raise exception 'Member could publish as another participant';
    exception when insufficient_privilege then null;
    end;
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
do $$
begin
  if (select count(*) from public.team_direct_messages where id = '20000000-0000-0000-0000-0000000000d1') <> 1 then
    raise exception 'Recipient could not read an incoming message';
  end if;
  begin
    perform public.team_send_direct_message(
      '10000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1',
      '20000000-0000-0000-0000-0000000000d1', 'Merhaba'
    );
    raise exception 'Another sender reused a message id';
  exception when sqlstate 'PT409' then null;
  end;
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    perform set_config('realtime.topic', 'team-presence:10000000-0000-0000-0000-0000000000d1:00000000-0000-0000-0000-0000000000d1', true);
    if not exists (select 1 from realtime.messages where extension = 'presence'
      and topic = 'team-presence:10000000-0000-0000-0000-0000000000d1:00000000-0000-0000-0000-0000000000d1') then
      raise exception 'Workspace colleague could not read Presence';
    end if;
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
do $$
begin
  if exists (select 1 from public.team_direct_messages where id = '20000000-0000-0000-0000-0000000000d1') then
    raise exception 'A nonparticipant in the same workspace could read the message';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d4';
do $$
begin
  if exists (select 1 from public.team_direct_messages where id = '20000000-0000-0000-0000-0000000000d1')
    or team_private.can_use_presence_topic('team-presence:10000000-0000-0000-0000-0000000000d1:00000000-0000-0000-0000-0000000000d1', false) then
    raise exception 'Another workspace could see private communication data';
  end if;
end;
$$;

reset role;
delete from public.workspace_members where workspace_id = '10000000-0000-0000-0000-0000000000d1'
  and user_id = '00000000-0000-0000-0000-0000000000d2';

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
do $$
begin
  if exists (select 1 from public.team_direct_messages where id = '20000000-0000-0000-0000-0000000000d1')
    or exists (select 1 from public.team_chat_members('10000000-0000-0000-0000-0000000000d1')) then
    raise exception 'Former member retained conversation or roster access';
  end if;
end;
$$;

rollback;
