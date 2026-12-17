begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000001', 'Pilot A'),
  ('10000000-0000-0000-0000-000000000002', 'Pilot B');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'editor'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'viewer'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 'editor');
insert into public.team_contacts (workspace_id, id, name) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Kişi A'),
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Kişi B');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
begin
  if (select count(*) from public.team_contacts) <> 1 then
    raise exception 'Editor should see only their workspace contacts';
  end if;
  update public.team_contacts set name = 'Güncel kişi', revision = 2
    where id = '20000000-0000-0000-0000-000000000001';
  if not found then raise exception 'Editor should be able to update'; end if;

  begin
    update public.team_contacts set name = 'Eski düzenleme', revision = 2
      where id = '20000000-0000-0000-0000-000000000001';
    raise exception 'Stale revision was accepted';
  exception when serialization_failure then null;
  end;

  begin
    insert into public.team_quotes (workspace_id, no, contact_id)
    values ('10000000-0000-0000-0000-000000000001', 'A-1', '20000000-0000-0000-0000-000000000002');
    raise exception 'Cross-workspace contact was accepted';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.team_contacts (workspace_id, name)
    values ('10000000-0000-0000-0000-000000000002', 'Yetkisiz kişi');
    raise exception 'Editor wrote to another workspace';
  exception when insufficient_privilege then null;
  end;

  insert into public.team_quotes (workspace_id, no, contact_id)
  values ('10000000-0000-0000-0000-000000000001', 'A-1', '20000000-0000-0000-0000-000000000001');
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$
begin
  if (select count(*) from public.team_contacts where name = 'Güncel kişi') <> 1
     or (select count(*) from public.team_quotes where no = 'A-1') <> 1 then
    raise exception 'Viewer cannot see shared records';
  end if;
  update public.team_contacts set name = 'Yetkisiz değişiklik', revision = 3
    where id = '20000000-0000-0000-0000-000000000001';
  if found then raise exception 'Viewer was able to update'; end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$
begin
  if exists (select 1 from public.team_quotes) then
    raise exception 'Another workspace could read the quote';
  end if;
end;
$$;

rollback;
