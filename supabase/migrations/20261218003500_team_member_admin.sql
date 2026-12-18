-- Ekip yönetimi: üyeleri listeleme, yetki değiştirme ve üyelikten çıkarma.
-- Yeni hesap açma Auth yönetici API'si gerektirdiği için `team-members` Edge işlevinde yapılır;
-- işlev üyeliği aşağıdaki yalnızca sunucu anahtarına açık işlevle yazar.
-- Ekranda "Yönetici" olarak gösterilen rol, mevcut `owner` rolüdür.

create function team_private.is_workspace_owner(target uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = target and user_id = (select auth.uid()) and role = 'owner'
  );
$$;
revoke all on function team_private.is_workspace_owner(uuid) from public;
grant execute on function team_private.is_workspace_owner(uuid) to authenticated;

-- Üyeler ad ve yetkileri görür; e-posta ve son giriş yalnızca yöneticiye döner.
create function public.team_workspace_members(target_workspace uuid)
returns table (user_id uuid, display_name text, email text, role text, last_sign_in_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with viewer as (select team_private.is_workspace_owner(target_workspace) as owner)
  select u.id,
    left(coalesce(
      nullif(btrim(u.raw_user_meta_data->>'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Üye ' || left(u.id::text, 8)
    ), 80),
    case when viewer.owner then u.email::text end,
    m.role,
    case when viewer.owner then u.last_sign_in_at end
  from public.workspace_members m
  join auth.users u on u.id = m.user_id
  cross join viewer
  where m.workspace_id = target_workspace and team_private.can_access(target_workspace, false)
  order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, 2, u.id;
$$;

create function team_private.lock_workspace_members(target uuid)
returns void
language sql volatile set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('workspace-members:' || target::text, 0));
$$;
revoke all on function team_private.lock_workspace_members(uuid) from public;

create function public.team_set_member_role(target_workspace uuid, target_user uuid, next_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  member_role text;
begin
  if not team_private.is_workspace_owner(target_workspace) then
    raise exception 'Member management requires a workspace owner' using errcode = '42501';
  end if;
  if next_role is null or next_role not in ('owner', 'editor', 'viewer') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;
  perform team_private.lock_workspace_members(target_workspace);
  select m.role into member_role from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = target_user for update;
  if not found then
    raise exception 'Workspace member not found' using errcode = 'P0002';
  end if;
  if member_role = next_role then return; end if;
  if member_role = 'owner' and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.role = 'owner' and m.user_id <> target_user
  ) then
    raise exception 'Workspace needs at least one owner' using errcode = '23514';
  end if;
  update public.workspace_members set role = next_role
  where workspace_id = target_workspace and user_id = target_user;
end;
$$;

-- Üyelikten çıkarılan hesabın geçmiş mesajları ve kayıtları korunur; erişimi kalkar.
create function public.team_remove_member(target_workspace uuid, target_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  member_role text;
begin
  if not team_private.is_workspace_owner(target_workspace) then
    raise exception 'Member management requires a workspace owner' using errcode = '42501';
  end if;
  perform team_private.lock_workspace_members(target_workspace);
  select m.role into member_role from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = target_user for update;
  if not found then
    raise exception 'Workspace member not found' using errcode = 'P0002';
  end if;
  if member_role = 'owner' and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.role = 'owner' and m.user_id <> target_user
  ) then
    raise exception 'Workspace needs at least one owner' using errcode = '23514';
  end if;
  delete from public.workspace_members where workspace_id = target_workspace and user_id = target_user;
end;
$$;

-- Yalnızca `team-members` Edge işlevi (sunucu anahtarı) çağırır. İşlev çağıranın oturumunu
-- doğrular; burada yöneticilik bir kez daha denetlenir.
create function public.team_admin_add_member(
  target_workspace uuid, actor uuid, target_email text, next_role text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  target_user uuid;
begin
  if actor is null or not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target_workspace and m.user_id = actor and m.role = 'owner'
  ) then
    raise exception 'Member management requires a workspace owner' using errcode = '42501';
  end if;
  if next_role is null or next_role not in ('owner', 'editor', 'viewer') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;
  select u.id into target_user from auth.users u where lower(u.email) = lower(btrim(target_email));
  if not found then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  perform team_private.lock_workspace_members(target_workspace);
  insert into public.workspace_members (workspace_id, user_id, role)
  values (target_workspace, target_user, next_role)
  on conflict (workspace_id, user_id) do nothing;
  if not found then
    raise exception 'Account is already a workspace member' using errcode = '23505';
  end if;
  return jsonb_build_object('user_id', target_user, 'role', next_role);
end;
$$;

-- Hesap var mı: Edge işlevi yeni hesap açmadan önce sorar (yalnızca sunucu anahtarı).
create function public.team_admin_account_exists(target_email text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(btrim(target_email)));
$$;

revoke all on function public.team_workspace_members(uuid),
  public.team_set_member_role(uuid, uuid, text),
  public.team_remove_member(uuid, uuid),
  public.team_admin_add_member(uuid, uuid, text, text),
  public.team_admin_account_exists(text) from public, anon, authenticated;
grant execute on function public.team_workspace_members(uuid),
  public.team_set_member_role(uuid, uuid, text),
  public.team_remove_member(uuid, uuid) to authenticated;
grant execute on function public.team_admin_add_member(uuid, uuid, text, text),
  public.team_admin_account_exists(text) to service_role;
