begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f2'),
  ('00000000-0000-0000-0000-0000000000f3');
insert into public.workspaces (id,name) values
  ('10000000-0000-0000-0000-0000000000f1','Avatar fixture'),
  ('10000000-0000-0000-0000-0000000000f2','Other avatar fixture');
insert into public.workspace_members (workspace_id,user_id,role) values
  ('10000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000f1','viewer'),
  ('10000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000f2','editor'),
  ('10000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3','owner');

do $$
begin
  if has_function_privilege('anon','public.team_profile_avatars(uuid)','execute')
    or has_function_privilege('anon','public.team_set_profile_avatar(uuid,text)','execute')
    or has_table_privilege('authenticated','team_private.member_avatars','select,insert,update,delete') then
    raise exception 'Unintended avatar privileges';
  end if;
end;
$$;

set local app.avatar_fixture = 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAA+klEQVR4nO3RQQ0AIAzAwClBJzpRhIw9ekkFNLk592mxWT+IBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAAA33QdtIQVHD9D5OwAAAABJRU5ErkJggg==';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';

do $$
declare
  room uuid := '10000000-0000-0000-0000-0000000000f1';
  other_room uuid := '10000000-0000-0000-0000-0000000000f2';
  fixture text := current_setting('app.avatar_fixture');
  invalid text;
begin
  perform public.team_set_profile_avatar(room,fixture);
  if not exists (select 1 from public.team_profile_avatars(room) where user_id = auth.uid() and png_base64 = fixture) then
    raise exception 'A member could not save their normalized avatar';
  end if;
  foreach invalid in array array[
    'https://example.test/remote.png',
    repeat('A',93340),
    encode(set_byte(decode(fixture,'base64'),19,127),'base64'),
    encode(set_byte(decode(fixture,'base64'),33,255),'base64')
  ] loop
    begin
      perform public.team_set_profile_avatar(room,replace(invalid,E'\n',''));
      raise exception 'An invalid avatar was accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform public.team_set_profile_avatar(other_room,fixture);
    raise exception 'A nonmember uploaded to another workspace';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.team_profile_avatars(other_room);
    raise exception 'A nonmember read another workspace';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
do $$
declare
  room uuid := '10000000-0000-0000-0000-0000000000f1';
  fixture text := current_setting('app.avatar_fixture');
begin
  if not exists (select 1 from public.team_profile_avatars(room)
      where user_id = '00000000-0000-0000-0000-0000000000f1' and png_base64 = fixture) then
    raise exception 'The photo was not shared with workspace members';
  end if;
  perform public.team_set_profile_avatar(room,fixture);
  perform public.team_set_profile_avatar(room,null);
  if (select count(*) from public.team_profile_avatars(room)) <> 1
    or exists (select 1 from public.team_profile_avatars(room) where user_id = auth.uid()) then
    raise exception 'Clearing a profile photo affected another user';
  end if;
end;
$$;

reset role;
delete from public.workspace_members
  where workspace_id = '10000000-0000-0000-0000-0000000000f1'
    and user_id = '00000000-0000-0000-0000-0000000000f1';
do $$
begin
  if exists (select 1 from team_private.member_avatars) then
    raise exception 'Removed membership retained a private photo';
  end if;
end;
$$;

rollback;
