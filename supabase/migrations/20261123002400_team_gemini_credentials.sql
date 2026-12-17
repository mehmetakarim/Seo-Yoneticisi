begin;

create extension if not exists supabase_vault;

create table team_private.gemini_settings (
  workspace_id uuid primary key references public.workspaces(id),
  vault_secret_id uuid not null unique,
  models text[] not null check (cardinality(models) between 1 and 32),
  version integer not null check (version > 0),
  updated_by uuid not null,
  updated_at timestamptz not null default clock_timestamp()
);
alter table team_private.gemini_settings enable row level security;
revoke all on team_private.gemini_settings from public, anon, authenticated, service_role;

create function public.team_get_gemini_settings(target_workspace uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  stored_key text;
  stored_models text[];
  stored_version integer;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'Gemini credentials are server-only' using errcode = '42501';
  end if;

  select secret.decrypted_secret, settings.models, settings.version
    into stored_key, stored_models, stored_version
  from team_private.gemini_settings settings
  left join vault.decrypted_secrets secret on secret.id = settings.vault_secret_id
  where settings.workspace_id = target_workspace;

  if not found then return null; end if;
  if stored_key is null or stored_key = '' then
    raise exception 'Gemini credential is missing from Vault' using errcode = 'PT503';
  end if;
  return jsonb_build_object('api_key', stored_key, 'models', stored_models, 'version', stored_version);
end;
$$;

create function public.team_set_gemini_settings(
  target_workspace uuid,
  target_owner uuid,
  new_api_key text,
  allowed_models text[],
  expected_version integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  settings team_private.gemini_settings%rowtype;
  next_version integer;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'Gemini credentials are server-only' using errcode = '42501';
  end if;

  if target_workspace is null or target_owner is null or expected_version is null
    or expected_version not between 0 and 2147483646
    or new_api_key is null or length(new_api_key) not between 20 and 1024
    or new_api_key collate "C" !~ '^[!-~]+$'
    or allowed_models is null or array_ndims(allowed_models) is distinct from 1
    or cardinality(allowed_models) not between 1 and 32
    or exists (
      select 1 from unnest(allowed_models) m(model)
      where case
        when m.model is null or length(m.model) - strpos(m.model, '-') not between 1 and 77 then true
        else m.model collate "C" !~ '^(gemini|gemma)-[a-z0-9][a-z0-9-]*([.][a-z0-9][a-z0-9-]*)*$'
          or m.model like '%-.%'
      end
    )
    or (select count(distinct m.model) from unnest(allowed_models) m(model)) <> cardinality(allowed_models) then
    raise exception 'Invalid Gemini credentials or allowed models' using errcode = '22023';
  end if;

  -- Serialize initial configuration and rotation, and hold the owner membership stable until commit.
  perform 1 from public.workspaces w where w.id = target_workspace for no key update;
  perform 1 from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = target_owner and m.role = 'owner' for share;
  if not found then
    raise exception 'Only a current workspace owner may configure Gemini' using errcode = '42501';
  end if;

  select current_settings.* into settings
  from team_private.gemini_settings current_settings
  where current_settings.workspace_id = target_workspace;

  if coalesce(settings.version, 0) <> expected_version then
    raise exception 'Gemini settings version changed' using errcode = 'PT409';
  end if;
  next_version := expected_version + 1;

  if expected_version = 0 then
    insert into team_private.gemini_settings (workspace_id, vault_secret_id, models, version, updated_by)
    values (target_workspace,
      vault.create_secret(new_api_key, null, 'SEO Yoneticisi workspace Gemini API key'),
      allowed_models, next_version, target_owner);
  else
    perform vault.update_secret(settings.vault_secret_id, new_api_key);
    if not exists (select 1 from vault.decrypted_secrets secret where secret.id = settings.vault_secret_id) then
      raise exception 'Gemini credential is missing from Vault' using errcode = 'PT503';
    end if;
    update team_private.gemini_settings s set models = allowed_models, version = next_version,
      updated_by = target_owner, updated_at = clock_timestamp()
    where s.workspace_id = target_workspace;
  end if;

  return jsonb_build_object('version', next_version);
end;
$$;

revoke all on function public.team_get_gemini_settings(uuid),
  public.team_set_gemini_settings(uuid,uuid,text,text[],integer) from public, anon, authenticated;
grant execute on function public.team_get_gemini_settings(uuid),
  public.team_set_gemini_settings(uuid,uuid,text,text[],integer) to service_role;

notify pgrst, 'reload schema';
commit;
