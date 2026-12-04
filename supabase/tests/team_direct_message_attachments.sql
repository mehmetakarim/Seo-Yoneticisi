begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'attachment-sender@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'attachment-recipient@example.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'attachment-colleague@example.test');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-0000000000f1', 'Chat file fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f1', 'viewer'),
  ('10000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2', 'editor'),
  ('10000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f3', 'owner');

do $$
begin
  if has_function_privilege('anon', 'public.team_send_direct_message_with_files(uuid,uuid,uuid,text,jsonb)', 'execute') then
    raise exception 'Anonymous users can send attachments';
  end if;
  if not exists (select 1 from storage.buckets where id = 'team-chat-attachments'
    and not public and file_size_limit = 6291456) then
    raise exception 'Expected a private bucket with a six MiB limit';
  end if;
end;
$$;

-- Deliberately broad fixture policies simulate a project that grants generic Storage access.
create policy test_generic_attachment_reads on storage.objects for select to authenticated, anon using (true);
create policy test_generic_attachment_writes on storage.objects for all to authenticated using (true) with check (true);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
set local storage.operation = 'storage.object.upload';

-- This SQL fixture represents the Storage API metadata rows, without uploading binaries.
insert into storage.objects (bucket_id, name, owner_id, metadata)
values ('team-chat-attachments',
  '10000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000f1/20000000-0000-0000-0000-0000000000f1/30000000-0000-0000-0000-0000000000f1',
  '00000000-0000-0000-0000-0000000000f1', '{"size":20,"mimetype":"application/pdf"}');

do $$
begin
  begin
    insert into storage.objects (bucket_id, name, owner_id, metadata)
    values ('team-chat-attachments',
      '10000000-0000-0000-0000-0000000000f1/00000000-0000-0000-0000-0000000000f2/20000000-0000-0000-0000-0000000000f1/30000000-0000-0000-0000-0000000000f2',
      '00000000-0000-0000-0000-0000000000f1', '{"size":20,"mimetype":"application/pdf"}');
    raise exception 'A sender could upload into a colleague''s folder';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local storage.operation = 'storage.object.get_authenticated';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'A recipient could read an unpublished upload';
  end if;
  perform set_config('storage.operation', 'object.get_authenticated_info', true);
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'A recipient could read metadata for an unpublished upload';
  end if;
end;
$$;

set local storage.operation = 'storage.object.get_authenticated';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000f1';
  recipient uuid := '00000000-0000-0000-0000-0000000000f2';
  message uuid := '20000000-0000-0000-0000-0000000000f1';
  files jsonb := '[{"id":"30000000-0000-0000-0000-0000000000f1","name":"Teklif.pdf","mime":"application/pdf","bytes":20}]';
  saved jsonb;
begin
  if not exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'A sender could not verify their staged upload';
  end if;
  begin
    perform public.team_send_direct_message_with_files(ws, recipient, message, '', jsonb_set(files, '{0,bytes}', '21'));
    raise exception 'The RPC accepted a changed file size';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_send_direct_message_with_files(ws, recipient, message, '', files || files);
    raise exception 'The RPC accepted duplicate attachment IDs';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_send_direct_message_with_files(ws, recipient, message, '', jsonb_set(files, '{0,name}', '"../Teklif.pdf"'));
    raise exception 'The RPC accepted a path in the display filename';
  exception when invalid_parameter_value then null;
  end;
  saved := public.team_send_direct_message_with_files(ws, recipient, message, '', files);
  if saved->>'body' is distinct from '' or saved->'attachments' is distinct from files
    or saved is distinct from public.team_send_direct_message_with_files(ws, recipient, message, '', files) then
    raise exception 'The attachment-only send or identical retry failed';
  end if;
  begin
    perform public.team_send_direct_message_with_files(ws, recipient, message, 'Changed', files);
    raise exception 'A modified request reused a committed message ID';
  exception when sqlstate 'PT409' then null;
  end;
  saved := public.team_send_direct_message(ws, recipient, '20000000-0000-0000-0000-0000000000f2', 'Merhaba');
  if saved->>'body' is distinct from 'Merhaba' or saved->'attachments' is distinct from '[]'::jsonb then
    raise exception 'The old text-only RPC failed';
  end if;
  update storage.objects set metadata = '{}'::jsonb where bucket_id = 'team-chat-attachments';
  if found then raise exception 'An uploaded attachment was editable'; end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$
begin
  if (select count(*) from storage.objects where bucket_id = 'team-chat-attachments') <> 1
    or (select count(*) from public.team_direct_messages where attachments <> '[]'::jsonb) <> 1 then
    raise exception 'The intended recipient could not access the attachment';
  end if;
end;
$$;

set local storage.operation = 'object.get_authenticated_info';
do $$
begin
  if (select count(*) from storage.objects where bucket_id = 'team-chat-attachments') <> 1 then
    raise exception 'The intended recipient could not read attachment metadata';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f3';
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'A nonparticipant workspace owner could read attachment metadata';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
set local storage.operation = 'storage.object.sign';
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'A participant could create a bearer URL for a private attachment';
  end if;
end;
$$;

set local storage.operation = 'storage.object.get_authenticated';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f3';
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments')
    or exists (select 1 from public.team_direct_messages where attachments <> '[]'::jsonb) then
    raise exception 'A nonparticipant workspace owner could read a private attachment';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'An anonymous actor could read a private attachment';
  end if;
  perform set_config('storage.operation', 'object.get_authenticated_info', true);
  if exists (select 1 from storage.objects where bucket_id = 'team-chat-attachments') then
    raise exception 'An anonymous actor could read private attachment metadata';
  end if;
end;
$$;

rollback;
