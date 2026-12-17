begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000081'),
  ('00000000-0000-0000-0000-000000000082'),
  ('00000000-0000-0000-0000-000000000083');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000081', 'IdeaSoft token fixture'),
  ('10000000-0000-0000-0000-000000000082', 'Other IdeaSoft token fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000081', '00000000-0000-0000-0000-000000000081', 'owner'),
  ('10000000-0000-0000-0000-000000000081', '00000000-0000-0000-0000-000000000082', 'editor'),
  ('10000000-0000-0000-0000-000000000082', '00000000-0000-0000-0000-000000000083', 'owner');

do $$
declare
  role_name text;
begin
  foreach role_name in array array['authenticated', 'anon'] loop
    if has_function_privilege(role_name, 'public.team_get_ideasoft_token(uuid,text)', 'EXECUTE')
      or has_function_privilege(role_name, 'public.team_set_ideasoft_token(uuid,uuid,text,text,bigint)', 'EXECUTE')
      or has_table_privilege(role_name, 'team_private.ideasoft_tokens', 'SELECT') then
      raise exception 'A desktop role has direct IdeaSoft token access';
    end if;
  end loop;
  if has_table_privilege('service_role', 'team_private.ideasoft_tokens', 'SELECT') then
    raise exception 'The private binding table can be read outside its RPC';
  end if;
end;
$$;

-- Even if a migration were to accidentally grant EXECUTE, a desktop role and
-- a forged JWT role GUC still cannot read or write service-role integration secrets.
grant execute on function public.team_get_ideasoft_token(uuid,text),
  public.team_set_ideasoft_token(uuid,uuid,text,text,bigint) to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
begin
  begin
    perform public.team_get_ideasoft_token('10000000-0000-0000-0000-000000000081', 'https://merchant.example.com');
    raise exception 'A forged JWT role reached the token getter';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_ideasoft_token('10000000-0000-0000-0000-000000000081', '00000000-0000-0000-0000-000000000081',
      'https://merchant.example.com', 'synthetic-forged-role-token', 0);
    raise exception 'A forged JWT role reached the token setter';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
revoke execute on function public.team_get_ideasoft_token(uuid,text),
  public.team_set_ideasoft_token(uuid,uuid,text,text,bigint) from authenticated;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000081';
  other_ws uuid := '10000000-0000-0000-0000-000000000082';
  owner_id uuid := '00000000-0000-0000-0000-000000000081';
  editor_id uuid := '00000000-0000-0000-0000-000000000082';
  merchant text := 'https://merchant.example.com';
  other_merchant text := 'https://other.example.com';
begin
  if public.team_get_ideasoft_token(ws, merchant) is not null then
    raise exception 'Uninitialized workspace returned a token';
  end if;
  begin
    perform public.team_set_ideasoft_token(ws, editor_id, merchant, 'synthetic-editor-token', 0);
    raise exception 'Editor rotated the token';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_ideasoft_token(other_ws, owner_id, merchant, 'synthetic-other-token', 0);
    raise exception 'Owner rotated another workspace token';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_set_ideasoft_token(ws, owner_id, merchant || '/admin-api', 'synthetic-first-token', 0);
    raise exception 'A merchant URL path was accepted as an origin';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_set_ideasoft_token(ws, owner_id, merchant, 'synthetic-bad' || chr(10) || 'token', 0);
    raise exception 'A token with a header control character was accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.team_set_ideasoft_token(ws, owner_id, merchant, 'synthetic-first-token', 0) is distinct from '{"version":1}'::jsonb then
    raise exception 'First rotation failed or exposed a token in the setter response';
  end if;
  if public.team_get_ideasoft_token(ws, merchant) is distinct from '{"token":"synthetic-first-token","version":1}'::jsonb then
    raise exception 'First rotation did not save the token and its version';
  end if;
  if public.team_get_ideasoft_token(other_ws, merchant) is not null
    or public.team_get_ideasoft_token(ws, other_merchant) is not null then
    raise exception 'The token leaked across workspace or merchant origin';
  end if;
  begin
    perform public.team_set_ideasoft_token(ws, owner_id, other_merchant, 'synthetic-other-merchant-token', 1);
    raise exception 'Rotation accepted another merchant origin';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_set_ideasoft_token(ws, owner_id, merchant, 'synthetic-second-token', 1) is distinct from '{"version":2}'::jsonb then
    raise exception 'Current version could not rotate the token';
  end if;
  begin
    perform public.team_set_ideasoft_token(ws, owner_id, merchant, 'synthetic-stale-token', 1);
    raise exception 'Old version replaced the current token';
  exception when sqlstate 'PT409' then null;
  end;
  if public.team_get_ideasoft_token(ws, merchant) is distinct from '{"token":"synthetic-second-token","version":2}'::jsonb then
    raise exception 'Stored token or version is incorrect after rotation';
  end if;
end;
$$;
reset role;

update public.workspace_members set role = 'editor'
where workspace_id = '10000000-0000-0000-0000-000000000081' and user_id = '00000000-0000-0000-0000-000000000081';

set local role service_role;
do $$
begin
  begin
    perform public.team_set_ideasoft_token('10000000-0000-0000-0000-000000000081', '00000000-0000-0000-0000-000000000081',
      'https://merchant.example.com', 'synthetic-now-editor-token', 2);
    raise exception 'Former owner still rotated the token';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from team_private.ideasoft_tokens t join vault.decrypted_secrets s on s.id = t.vault_secret_id
    where t.workspace_id = '10000000-0000-0000-0000-000000000081' and t.version = 2
      and s.decrypted_secret = 'synthetic-second-token'
  ) then
    raise exception 'The binding does not point to the rotated Vault secret';
  end if;
end;
$$;

rollback;
