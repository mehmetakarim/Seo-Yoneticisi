begin;
set local lock_timeout = '4s';

-- Storage can check authenticated object metadata before serving a private download.
alter policy guard_direct_attachment_reads on storage.objects using (
  bucket_id is distinct from 'team-chat-attachments'
  or (
    storage.allow_any_operation(array['object.get_authenticated', 'object.upload'])
    and owner_id = (select auth.uid())::text
    and team_private.can_stage_direct_attachment(name)
  )
  or (
    storage.allow_any_operation(array['object.get_authenticated', 'object.get_authenticated_info', 'object.upload'])
    and team_private.can_read_direct_attachment(name)
  )
);

commit;
