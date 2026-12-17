begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000094'),
  ('00000000-0000-0000-0000-000000000095'),
  ('00000000-0000-0000-0000-000000000096');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000094', 'Gemini configuration fixture'),
  ('10000000-0000-0000-0000-000000000095', 'Other Gemini configuration fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000094', '00000000-0000-0000-0000-000000000094', 'owner'),
  ('10000000-0000-0000-0000-000000000094', '00000000-0000-0000-0000-000000000095', 'editor'),
  ('10000000-0000-0000-0000-000000000095', '00000000-0000-0000-0000-000000000096', 'owner');

do $$
declare
  role_name text;
begin
  foreach role_name in array array['authenticated', 'anon'] loop
    if has_function_privilege(role_name, 'public.team_get_gemini_settings(uuid)', 'EXECUTE')
      or has_function_privilege(role_name, 'public.team_set_gemini_settings(uuid,uuid,text,text[],integer)', 'EXECUTE')
      or has_table_privilege(role_name, 'team_private.gemini_settings', 'SELECT') then
      raise exception 'A desktop role has direct Gemini credential access';
    end if;
  end loop;
  if has_table_privilege('service_role', 'team_private.gemini_settings', 'SELECT') then
    raise exception 'The private binding table can be read outside its RPC';
  end if;
end;
$$;

grant execute on function public.team_get_gemini_settings(uuid),
  public.team_set_gemini_settings(uuid,uuid,text,text[],integer) to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  begin
    perform public.team_get_gemini_settings('10000000-0000-0000-0000-000000000094');
    raise exception 'A forged JWT role could read a Gemini credential';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_gemini_settings('10000000-0000-0000-0000-000000000094',
      '00000000-0000-0000-0000-000000000094', 'synthetic-forged-role-gemini-key', array['gemini-test'], 0);
    raise exception 'A forged JWT role could write a Gemini credential';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
revoke execute on function public.team_get_gemini_settings(uuid),
  public.team_set_gemini_settings(uuid,uuid,text,text[],integer) from authenticated;

set local role service_role;
do $$
declare
  workspace uuid := '10000000-0000-0000-0000-000000000094';
  other_workspace uuid := '10000000-0000-0000-0000-000000000095';
  owner_id uuid := '00000000-0000-0000-0000-000000000094';
  editor_id uuid := '00000000-0000-0000-0000-000000000095';
  first_key text := 'synthetic-initial-gemini-key';
  next_key text := 'synthetic-replacement-gemini-key';
  first_models text[] := array['gemini-2.5-flash', 'gemma-test'];
  next_models text[] := array['gemini-3.6-flash', 'gemma-' || repeat('a', 77)];
  invalid_models text[];
begin
  if public.team_get_gemini_settings(workspace) is not null then
    raise exception 'An uninitialized workspace returned a configuration';
  end if;
  begin
    perform public.team_set_gemini_settings(workspace, editor_id, first_key, first_models, 0);
    raise exception 'An editor set Gemini credentials';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_gemini_settings(other_workspace, owner_id, first_key, first_models, 0);
    raise exception 'An owner set another workspace credential';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_gemini_settings(workspace, owner_id, first_key || chr(10), first_models, 0);
    raise exception 'A key with a header control character was accepted';
  exception when invalid_parameter_value then null;
  end;
  for invalid_models in
    select models from (values
      (array[]::text[]), (array['gemini-test', 'gemini-test']), (array['gemini-test', null]), (array['model/wrong']),
      (array['gemini-2-.5']), (array['gemini-2.-5']), (array['gemini-2..5']), (array['gemini-2.']),
      (array['gemma-' || repeat('a', 78)])
    ) as rejected(models)
  loop
    begin
      perform public.team_set_gemini_settings(workspace, owner_id, first_key, invalid_models, 0);
      raise exception 'An invalid model list was accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  if public.team_set_gemini_settings(workspace, owner_id, first_key, first_models, 0) is distinct from '{"version":1}'::jsonb then
    raise exception 'First configuration failed or returned credential data';
  end if;
  if public.team_get_gemini_settings(workspace)
    is distinct from jsonb_build_object('api_key', first_key, 'models', first_models, 'version', 1) then
    raise exception 'The configuration did not save the key, models and version';
  end if;
  if public.team_get_gemini_settings(other_workspace) is not null then
    raise exception 'The credential leaked across workspaces';
  end if;
  if public.team_set_gemini_settings(workspace, owner_id, next_key, next_models, 1) is distinct from '{"version":2}'::jsonb then
    raise exception 'Current version could not rotate the key and models';
  end if;
  begin
    perform public.team_set_gemini_settings(workspace, owner_id, first_key, first_models, 1);
    raise exception 'The old version replaced the current configuration';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_get_gemini_settings(workspace)
    is distinct from jsonb_build_object('api_key', next_key, 'models', next_models, 'version', 2) then
    raise exception 'The old version affected the key or model list';
  end if;
end;
$$;
reset role;

update public.workspace_members set role = 'editor'
where workspace_id = '10000000-0000-0000-0000-000000000094' and user_id = '00000000-0000-0000-0000-000000000094';

set local role service_role;
do $$
begin
  begin
    perform public.team_set_gemini_settings('10000000-0000-0000-0000-000000000094',
      '00000000-0000-0000-0000-000000000094', 'synthetic-former-owner-gemini-key', array['gemini-test'], 2);
    raise exception 'A former owner could still rotate the credential';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from team_private.gemini_settings settings
    join vault.decrypted_secrets secret on secret.id = settings.vault_secret_id
    where settings.workspace_id = '10000000-0000-0000-0000-000000000094'
      and settings.version = 2 and secret.decrypted_secret = 'synthetic-replacement-gemini-key'
  ) then
    raise exception 'The binding does not point to the rotated Vault secret';
  end if;
end;
$$;

rollback;
