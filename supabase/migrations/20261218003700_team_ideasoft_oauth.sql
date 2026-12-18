-- IdeaSoft OAuth bağlantısı: yönetici bir kez Client ID / Client Secret ile yetki verir,
-- erişim token'ı (24 saat) sunucuda yenileme token'ı (2 ay, her yenilemede değişir) ile tazelenir.
-- Client Secret ve yenileme token'ı Vault'ta durur; erişim token'ı mevcut
-- team_private.ideasoft_tokens kaydına yazılır, böylece team-ideasoft işlevinin geri kalanı değişmez.
-- Bütün işlevler yalnızca sunucu anahtarıyla (service_role) çağrılabilir.
begin;

create table team_private.ideasoft_oauth (
  workspace_id uuid primary key references public.workspaces(id),
  -- Etkin bağlantı
  origin text,
  client_id text,
  secret_id uuid unique,            -- Vault: {"client_secret","refresh_token"}
  access_expires_at timestamptz,
  connected_by uuid,
  connected_at timestamptz,
  needs_reauth boolean not null default false,
  -- Yenileme token'ı her kullanımda değiştiği için aynı anda tek yenileme yapılır.
  refresh_claim uuid,
  refresh_claimed_at timestamptz,
  -- Onay bekleyen yetkilendirme; tamamlanana kadar etkin bağlantıya dokunmaz.
  pending_origin text,
  pending_client_id text,
  pending_secret_id uuid unique,    -- Vault: client secret
  pending_state_hash text unique,
  pending_expires_at timestamptz,
  pending_by uuid,
  pending_error text
);
alter table team_private.ideasoft_oauth enable row level security;
revoke all on team_private.ideasoft_oauth from public, anon, authenticated, service_role;

create function team_private.require_service_role()
returns void language plpgsql stable set search_path = '' as $$
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'IdeaSoft OAuth is server-only' using errcode = '42501';
  end if;
end
$$;

create function team_private.valid_oauth_text(value text, max_length integer)
returns boolean language sql immutable set search_path = '' as $$
  select value is not null and length(value) between 1 and max_length and value ~ '^[!-~]+$'
$$;

create function team_private.drop_vault_secret(target uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if target is not null then delete from vault.secrets where id = target; end if;
end
$$;

-- Yetkilendirmeyi başlatır: Client Secret'ı Vault'a koyar, tek kullanımlık state özetini kaydeder.
create function public.team_ideasoft_oauth_begin(
  target_workspace uuid, target_owner uuid, target_origin text,
  new_client_id text, new_client_secret text, state_hash text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  previous uuid;
begin
  perform team_private.require_service_role();
  if target_workspace is null or target_owner is null
    or target_origin is null or length(target_origin) > 261
    or target_origin !~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    or not team_private.valid_oauth_text(new_client_id, 200)
    or not team_private.valid_oauth_text(new_client_secret, 400)
    or state_hash is null or state_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid IdeaSoft OAuth request' using errcode = '22023';
  end if;
  perform 1 from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = target_owner and m.role = 'owner' for share;
  if not found then
    raise exception 'Only a workspace owner may connect IdeaSoft' using errcode = '42501';
  end if;

  insert into team_private.ideasoft_oauth (workspace_id) values (target_workspace)
  on conflict (workspace_id) do nothing;
  select o.pending_secret_id into previous from team_private.ideasoft_oauth o
  where o.workspace_id = target_workspace for update;
  update team_private.ideasoft_oauth o set
    pending_origin = target_origin, pending_client_id = new_client_id,
    pending_secret_id = vault.create_secret(new_client_secret, null, 'Inside Manager IdeaSoft OAuth client secret (pending)'),
    pending_state_hash = state_hash, pending_expires_at = clock_timestamp() + interval '15 minutes',
    pending_by = target_owner, pending_error = null
  where o.workspace_id = target_workspace;
  perform team_private.drop_vault_secret(previous);
end;
$$;

-- Geri dönüş adımı: state özetiyle bekleyen yetkilendirmeyi bulur.
create function public.team_ideasoft_oauth_pending(state_hash text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  perform team_private.require_service_role();
  select jsonb_build_object('workspace', o.workspace_id, 'origin', o.pending_origin,
    'client_id', o.pending_client_id, 'client_secret', s.decrypted_secret)
  into result
  from team_private.ideasoft_oauth o
  join vault.decrypted_secrets s on s.id = o.pending_secret_id
  where o.pending_state_hash = team_ideasoft_oauth_pending.state_hash and o.pending_expires_at > clock_timestamp();
  return result;
end;
$$;

create function team_private.store_ideasoft_access(
  target_workspace uuid, target_origin text, access_token text, actor uuid
)
returns void language plpgsql set search_path = '' as $$
declare
  binding team_private.ideasoft_tokens%rowtype;
begin
  select t.* into binding from team_private.ideasoft_tokens t where t.workspace_id = target_workspace for update;
  if found then
    perform vault.update_secret(binding.vault_secret_id, access_token);
    update team_private.ideasoft_tokens t set origin = target_origin, version = binding.version + 1,
      rotated_by = actor, rotated_at = clock_timestamp()
    where t.workspace_id = target_workspace;
  else
    insert into team_private.ideasoft_tokens (workspace_id, origin, vault_secret_id, version, rotated_by)
    values (target_workspace, target_origin,
      vault.create_secret(access_token, null, 'SEO Yoneticisi workspace IdeaSoft access token'), 1, actor);
  end if;
end
$$;

-- Geri dönüş başarılı: bekleyen bağlantıyı etkinleştirir, iki token'ı saklar.
create function public.team_ideasoft_oauth_complete(
  state_hash text, access_token text, new_refresh_token text, expires_in integer
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  rec team_private.ideasoft_oauth%rowtype;
  client_secret text;
begin
  perform team_private.require_service_role();
  if not team_private.valid_oauth_text(access_token, 4096) or not team_private.valid_oauth_text(new_refresh_token, 4096)
    or expires_in is null or expires_in not between 60 and 31536000 then
    raise exception 'Invalid IdeaSoft OAuth tokens' using errcode = '22023';
  end if;
  select o.* into rec from team_private.ideasoft_oauth o
  where o.pending_state_hash = team_ideasoft_oauth_complete.state_hash and o.pending_expires_at > clock_timestamp() for update;
  if not found then
    raise exception 'IdeaSoft OAuth request expired' using errcode = 'PT409';
  end if;
  select s.decrypted_secret into client_secret from vault.decrypted_secrets s where s.id = rec.pending_secret_id;
  if client_secret is null then
    raise exception 'IdeaSoft OAuth secret is missing from Vault' using errcode = 'PT503';
  end if;
  perform vault.update_secret(rec.pending_secret_id,
    jsonb_build_object('client_secret', client_secret, 'refresh_token', new_refresh_token)::text);
  perform team_private.store_ideasoft_access(rec.workspace_id, rec.pending_origin, access_token, rec.pending_by);
  update team_private.ideasoft_oauth o set
    origin = rec.pending_origin, client_id = rec.pending_client_id, secret_id = rec.pending_secret_id,
    access_expires_at = clock_timestamp() + make_interval(secs => expires_in),
    connected_by = rec.pending_by, connected_at = clock_timestamp(), needs_reauth = false,
    refresh_claim = null, refresh_claimed_at = null,
    pending_origin = null, pending_client_id = null, pending_secret_id = null,
    pending_state_hash = null, pending_expires_at = null, pending_by = null, pending_error = null
  where o.workspace_id = rec.workspace_id;
  perform team_private.drop_vault_secret(rec.secret_id);
  return rec.workspace_id;
end;
$$;

-- Geri dönüş başarısız (kullanıcı reddetti ya da token alınamadı): nedeni kaydeder, state'i kapatır.
create function public.team_ideasoft_oauth_fail(state_hash text, reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  previous uuid;
begin
  perform team_private.require_service_role();
  update team_private.ideasoft_oauth o set
    pending_error = left(coalesce(reason, 'failed'), 80), pending_state_hash = null,
    pending_client_id = null, pending_origin = null, pending_expires_at = null
  where o.pending_state_hash = team_ideasoft_oauth_fail.state_hash
  returning o.pending_secret_id into previous;
  if found then
    update team_private.ideasoft_oauth o set pending_secret_id = null where o.pending_secret_id = previous;
    perform team_private.drop_vault_secret(previous);
  end if;
end;
$$;

-- Erişim token'ı dolmak üzereyse yenileme hakkını tek bir çağırana verir.
-- status: none (OAuth yok) | fresh | busy (başkası yeniliyor) | reauth | refresh (+ kimlik bilgileri)
create function public.team_ideasoft_oauth_claim(target_workspace uuid, target_origin text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  rec team_private.ideasoft_oauth%rowtype;
  stored jsonb;
  claim uuid := gen_random_uuid();
begin
  perform team_private.require_service_role();
  select o.* into rec from team_private.ideasoft_oauth o
  where o.workspace_id = target_workspace and o.secret_id is not null and o.origin = target_origin for update;
  if not found then return jsonb_build_object('status', 'none'); end if;
  if rec.needs_reauth then return jsonb_build_object('status', 'reauth'); end if;
  if rec.access_expires_at > clock_timestamp() + interval '5 minutes' then
    return jsonb_build_object('status', 'fresh');
  end if;
  if rec.refresh_claim is not null and rec.refresh_claimed_at > clock_timestamp() - interval '45 seconds' then
    return jsonb_build_object('status', 'busy');
  end if;
  select s.decrypted_secret::jsonb into stored from vault.decrypted_secrets s where s.id = rec.secret_id;
  if stored is null or stored->>'refresh_token' is null then
    raise exception 'IdeaSoft OAuth secret is missing from Vault' using errcode = 'PT503';
  end if;
  update team_private.ideasoft_oauth o set refresh_claim = claim, refresh_claimed_at = clock_timestamp()
  where o.workspace_id = target_workspace;
  return jsonb_build_object('status', 'refresh', 'claim', claim, 'client_id', rec.client_id,
    'client_secret', stored->>'client_secret', 'refresh_token', stored->>'refresh_token');
end;
$$;

-- Yenileme sonucu. Token'lar verilirse saklanır; verilmezse hak bırakılır,
-- `rejected` ise (IdeaSoft yenileme token'ını reddetti) yeniden yetkilendirme istenir.
create function public.team_ideasoft_oauth_refreshed(
  target_workspace uuid, claim uuid, access_token text, new_refresh_token text, expires_in integer, rejected boolean
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  rec team_private.ideasoft_oauth%rowtype;
  stored jsonb;
begin
  perform team_private.require_service_role();
  select o.* into rec from team_private.ideasoft_oauth o
  where o.workspace_id = target_workspace and o.refresh_claim = team_ideasoft_oauth_refreshed.claim for update;
  if not found then return false; end if;
  if access_token is null then
    update team_private.ideasoft_oauth o set refresh_claim = null, refresh_claimed_at = null,
      needs_reauth = o.needs_reauth or coalesce(rejected, false)
    where o.workspace_id = target_workspace;
    return true;
  end if;
  if not team_private.valid_oauth_text(access_token, 4096) or not team_private.valid_oauth_text(new_refresh_token, 4096)
    or expires_in is null or expires_in not between 60 and 31536000 then
    raise exception 'Invalid IdeaSoft OAuth tokens' using errcode = '22023';
  end if;
  select s.decrypted_secret::jsonb into stored from vault.decrypted_secrets s where s.id = rec.secret_id;
  perform vault.update_secret(rec.secret_id,
    jsonb_build_object('client_secret', stored->>'client_secret', 'refresh_token', new_refresh_token)::text);
  perform team_private.store_ideasoft_access(target_workspace, rec.origin, access_token, rec.connected_by);
  update team_private.ideasoft_oauth o set
    access_expires_at = clock_timestamp() + make_interval(secs => expires_in),
    refresh_claim = null, refresh_claimed_at = null, needs_reauth = false
  where o.workspace_id = target_workspace;
  return true;
end;
$$;

-- Ayarlar ekranı için durum; gizli değer döndürmez.
create function public.team_ideasoft_oauth_status(target_workspace uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  rec team_private.ideasoft_oauth%rowtype;
begin
  perform team_private.require_service_role();
  select o.* into rec from team_private.ideasoft_oauth o where o.workspace_id = target_workspace;
  if not found then return jsonb_build_object('connected', false, 'pending', false); end if;
  return jsonb_build_object(
    'connected', rec.secret_id is not null, 'needs_reauth', rec.needs_reauth,
    'origin', rec.origin, 'connected_at', rec.connected_at, 'access_expires_at', rec.access_expires_at,
    'pending', rec.pending_state_hash is not null and rec.pending_expires_at > clock_timestamp(),
    'pending_error', rec.pending_error);
end;
$$;

revoke all on function team_private.require_service_role(), team_private.valid_oauth_text(text,integer),
  team_private.drop_vault_secret(uuid), team_private.store_ideasoft_access(uuid,text,text,uuid)
  from public, anon, authenticated;
revoke all on function public.team_ideasoft_oauth_begin(uuid,uuid,text,text,text,text),
  public.team_ideasoft_oauth_pending(text), public.team_ideasoft_oauth_complete(text,text,text,integer),
  public.team_ideasoft_oauth_fail(text,text), public.team_ideasoft_oauth_claim(uuid,text),
  public.team_ideasoft_oauth_refreshed(uuid,uuid,text,text,integer,boolean),
  public.team_ideasoft_oauth_status(uuid) from public, anon, authenticated;
grant execute on function public.team_ideasoft_oauth_begin(uuid,uuid,text,text,text,text),
  public.team_ideasoft_oauth_pending(text), public.team_ideasoft_oauth_complete(text,text,text,integer),
  public.team_ideasoft_oauth_fail(text,text), public.team_ideasoft_oauth_claim(uuid,text),
  public.team_ideasoft_oauth_refreshed(uuid,uuid,text,text,integer,boolean),
  public.team_ideasoft_oauth_status(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
