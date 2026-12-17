begin;

create extension if not exists supabase_vault;

-- This table holds only the workspace binding and Vault UUID. The token lives in Vault.
create table team_private.ideasoft_tokens (
  workspace_id uuid primary key references public.workspaces(id),
  origin text not null,
  vault_secret_id uuid not null unique,
  version bigint not null check (version between 1 and 9007199254740991),
  rotated_by uuid not null,
  rotated_at timestamptz not null default clock_timestamp()
);
alter table team_private.ideasoft_tokens enable row level security;
revoke all on team_private.ideasoft_tokens from public, anon, authenticated, service_role;

create function public.team_get_ideasoft_token(target_workspace uuid, target_origin text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  stored_token text;
  stored_version bigint;
begin
  -- PostgREST sets the database role for the request. Unlike current_user in a definer
  -- function, this server-controlled role is still the caller's role here.
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'IdeaSoft tokens are server-only' using errcode = '42501';
  end if;

  select secret.decrypted_secret, binding.version into stored_token, stored_version
  from team_private.ideasoft_tokens binding
  left join vault.decrypted_secrets secret on secret.id = binding.vault_secret_id
  where binding.workspace_id = target_workspace and binding.origin = target_origin;

  if not found then return null; end if;
  if stored_token is null or stored_token = '' then
    raise exception 'IdeaSoft token is missing from Vault' using errcode = 'PT503';
  end if;
  return jsonb_build_object('token', stored_token, 'version', stored_version);
end;
$$;

create function public.team_set_ideasoft_token(
  target_workspace uuid, target_owner uuid, target_origin text, new_token text, expected_version bigint
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  binding team_private.ideasoft_tokens%rowtype;
  next_version bigint;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'IdeaSoft tokens are server-only' using errcode = '42501';
  end if;

  if target_workspace is null or target_owner is null or expected_version is null
    or expected_version not between 0 and 9007199254740990
    or target_origin is null or length(target_origin) > 261
    or target_origin !~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    or target_origin ~ '\.(localhost|local|internal|test|invalid)$'
    or new_token is null or length(new_token) not between 1 and 4096 or new_token !~ '^[!-~]+$' then
    raise exception 'Invalid IdeaSoft token rotation' using errcode = '22023';
  end if;

  -- Serialize first-time creation and later rotations in the same workspace.
  -- Keep the current owner membership stable until this transaction commits.
  perform 1 from public.workspaces w where w.id = target_workspace for no key update;
  perform 1 from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = target_owner and m.role = 'owner' for share;
  if not found then
    raise exception 'Only a current workspace owner may rotate the IdeaSoft token' using errcode = '42501';
  end if;

  select t.* into binding from team_private.ideasoft_tokens t where t.workspace_id = target_workspace;
  if found then
    if binding.origin <> target_origin or binding.version <> expected_version then
      raise exception 'IdeaSoft token binding or version changed' using errcode = 'PT409';
    end if;
    perform vault.update_secret(binding.vault_secret_id, new_token);
    if not exists (select 1 from vault.decrypted_secrets secret where secret.id = binding.vault_secret_id) then
      raise exception 'IdeaSoft token is missing from Vault' using errcode = 'PT503';
    end if;
    next_version := binding.version + 1;
    update team_private.ideasoft_tokens t set version = next_version, rotated_by = target_owner, rotated_at = clock_timestamp()
    where t.workspace_id = target_workspace;
  else
    if expected_version <> 0 then
      raise exception 'IdeaSoft token binding or version changed' using errcode = 'PT409';
    end if;
    next_version := 1;
    insert into team_private.ideasoft_tokens (workspace_id, origin, vault_secret_id, version, rotated_by)
    values (target_workspace, target_origin,
      vault.create_secret(new_token, null, 'SEO Yoneticisi workspace IdeaSoft access token'), next_version, target_owner);
  end if;

  return jsonb_build_object('version', next_version);
end;
$$;

revoke all on function public.team_get_ideasoft_token(uuid,text),
  public.team_set_ideasoft_token(uuid,uuid,text,text,bigint) from public, anon, authenticated;
grant execute on function public.team_get_ideasoft_token(uuid,text),
  public.team_set_ideasoft_token(uuid,uuid,text,text,bigint) to service_role;

notify pgrst, 'reload schema';
commit;
