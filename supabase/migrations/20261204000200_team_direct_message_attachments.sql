begin;

alter table public.team_direct_messages
  add column attachments jsonb not null default '[]'::jsonb,
  drop constraint team_direct_messages_body_check;
alter table public.team_direct_messages
  add constraint team_direct_messages_attachments_check check (
    jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 4
  ),
  add constraint team_direct_messages_body_check check (
    length(body) <= 2000
    and body = regexp_replace(body, '^[[:space:]]+|[[:space:]]+$', '', 'g')
    and (body <> '' or attachments <> '[]'::jsonb)
  );

-- Only opaque IDs appear in object keys. The original filename stays in the message.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-chat-attachments', 'team-chat-attachments', false, 6291456,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create function team_private.can_stage_direct_attachment(object_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when object_key ~ '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/){3}[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      and split_part(object_key, '/', 2) = (select auth.uid())::text
    then team_private.can_access(split_part(object_key, '/', 1)::uuid, false)
    else false
  end;
$$;

create function team_private.can_read_direct_attachment(object_key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when split_part(object_key, '/', 3) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  then exists (
    select 1 from public.team_direct_messages d
    where d.id = split_part(object_key, '/', 3)::uuid
      and (select auth.uid()) in (d.sender_id, d.recipient_id)
      and team_private.can_access(d.workspace_id, false)
      and object_key = d.workspace_id::text || '/' || d.sender_id::text || '/' || d.id::text || '/' || split_part(object_key, '/', 4)
      and d.attachments @> jsonb_build_array(jsonb_build_object('id', split_part(object_key, '/', 4)))
  ) else false end;
$$;

revoke all on function team_private.can_stage_direct_attachment(text) from public, anon, authenticated;
revoke all on function team_private.can_read_direct_attachment(text) from public, anon, authenticated;
grant execute on function team_private.can_stage_direct_attachment(text) to authenticated;
grant execute on function team_private.can_read_direct_attachment(text) to authenticated;

-- The sender can verify a staged object after a lost upload response. Other members
-- can read only named files of a committed message addressed to them.
create policy upload_own_direct_attachment on storage.objects
  for insert to authenticated with check (
    bucket_id = 'team-chat-attachments'
    and owner_id = (select auth.uid())::text
    and team_private.can_stage_direct_attachment(name)
  );
create policy read_participant_direct_attachment on storage.objects
  for select to authenticated using (
    bucket_id = 'team-chat-attachments'
    and ((owner_id = (select auth.uid())::text and team_private.can_stage_direct_attachment(name))
      or team_private.can_read_direct_attachment(name))
  );

-- These restrictive policies also protect this bucket from generic Storage policies.
-- Download through the authenticated route without creating a bearer URL.
create policy guard_direct_attachment_reads on storage.objects as restrictive
  for select to authenticated using (
    bucket_id is distinct from 'team-chat-attachments'
    or (storage.allow_any_operation(array['object.get_authenticated', 'object.upload'])
      and ((owner_id = (select auth.uid())::text and team_private.can_stage_direct_attachment(name))
        or team_private.can_read_direct_attachment(name)))
  );
create policy guard_direct_attachment_uploads on storage.objects as restrictive
  for insert to authenticated with check (
    bucket_id is distinct from 'team-chat-attachments'
    or (storage.allow_only_operation('object.upload') and owner_id = (select auth.uid())::text
      and team_private.can_stage_direct_attachment(name))
  );
create policy guard_anonymous_direct_attachments on storage.objects as restrictive
  for all to anon using (bucket_id is distinct from 'team-chat-attachments')
  with check (bucket_id is distinct from 'team-chat-attachments');

-- Keep uploaded objects immutable to clients. Replays use the same message and file IDs.
create policy guard_direct_attachment_updates on storage.objects as restrictive
  for update to authenticated using (bucket_id is distinct from 'team-chat-attachments')
  with check (bucket_id is distinct from 'team-chat-attachments');
create policy guard_direct_attachment_deletes on storage.objects as restrictive
  for delete to authenticated using (bucket_id is distinct from 'team-chat-attachments');

create function public.team_send_direct_message_with_files(
  target_workspace uuid, target_recipient uuid, message_id uuid, message_body text, message_attachments jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_body text := regexp_replace(message_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  member_count integer;
  file jsonb;
  file_id text;
  file_name text;
  file_mime text;
  file_size numeric;
  expected_key text;
  seen_ids text[] := array[]::text[];
  saved jsonb;
begin
  if actor_id is null then
    raise exception 'Direct message access denied' using errcode = '42501';
  end if;
  if target_workspace is null or target_recipient is null or target_recipient = actor_id
    or message_id is null or clean_body is null or length(clean_body) > 2000
    or jsonb_typeof(message_attachments) is distinct from 'array' then
    raise exception 'Invalid direct message' using errcode = '22023';
  end if;
  if jsonb_array_length(message_attachments) not between 1 and 4 then
    raise exception 'Invalid direct message attachments' using errcode = '22023';
  end if;

  perform 1 from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id in (actor_id, target_recipient)
  order by m.user_id for key share;
  get diagnostics member_count = row_count;
  if member_count <> 2 then
    raise exception 'Direct message access denied' using errcode = '42501';
  end if;

  for file in select value from jsonb_array_elements(message_attachments) loop
    if jsonb_typeof(file) is distinct from 'object' then
      raise exception 'Invalid direct message attachment' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_object_keys(file)) <> 4
      or jsonb_typeof(file->'id') is distinct from 'string'
      or jsonb_typeof(file->'name') is distinct from 'string'
      or jsonb_typeof(file->'mime') is distinct from 'string'
      or jsonb_typeof(file->'bytes') is distinct from 'number' then
      raise exception 'Invalid direct message attachment' using errcode = '22023';
    end if;
    file_id := file->>'id';
    file_name := file->>'name';
    file_mime := file->>'mime';
    file_size := (file->>'bytes')::numeric;
    if file_id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or file_id = any(seen_ids)
      or char_length(file_name) not between 1 and 160 or file_name ~ '[[:cntrl:]]'
      or strpos(file_name, '/') > 0 or strpos(file_name, chr(92)) > 0
      or file_name ~ U&'[\202A-\202E\2066-\2069]'
      or file_size not between 1 and 6291456 or file_size <> trunc(file_size)
      or not (case file_mime
        when 'application/pdf' then lower(file_name) like '%.pdf'
        when 'image/jpeg' then lower(file_name) like '%.jpg' or lower(file_name) like '%.jpeg'
        when 'image/png' then lower(file_name) like '%.png'
        when 'image/webp' then lower(file_name) like '%.webp'
        when 'image/gif' then lower(file_name) like '%.gif'
        else false end) then
      raise exception 'Invalid direct message attachment' using errcode = '22023';
    end if;
    seen_ids := array_append(seen_ids, file_id);
    expected_key := target_workspace::text || '/' || actor_id::text || '/' || message_id::text || '/' || file_id;
    perform 1 from storage.objects object
    where object.bucket_id = 'team-chat-attachments' and object.name = expected_key
      and object.owner_id = actor_id::text and object.metadata->>'mimetype' = file_mime
      and object.metadata->>'size' = file_size::integer::text
    for key share;
    if not found then
      raise exception 'Direct message attachment was not uploaded' using errcode = '22023';
    end if;
  end loop;

  insert into public.team_direct_messages as d (id, workspace_id, sender_id, recipient_id, body, attachments)
  values (message_id, target_workspace, actor_id, target_recipient, clean_body, message_attachments)
  on conflict (id) do nothing returning to_jsonb(d) into saved;
  if found then return saved; end if;

  select to_jsonb(d) into saved from public.team_direct_messages d
  where d.id = message_id and d.workspace_id = target_workspace
    and d.sender_id = actor_id and d.recipient_id = target_recipient and d.body = clean_body
    and d.attachments = message_attachments;
  if not found then
    raise exception 'Direct message conflict' using errcode = 'PT409';
  end if;
  return saved;
end;
$$;

revoke all on function public.team_send_direct_message_with_files(uuid,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.team_send_direct_message_with_files(uuid,uuid,uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
