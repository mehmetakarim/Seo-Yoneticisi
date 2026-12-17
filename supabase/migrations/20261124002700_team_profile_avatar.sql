begin;

create function team_private.valid_profile_png(png bytea)
returns boolean
language plpgsql immutable strict set search_path = ''
as $$
declare
  total integer := octet_length(png);
  position_at integer := 9;
  chunk_count integer := 0;
  chunk_size bigint;
  chunk_type text;
  has_data boolean := false;
begin
  if total not between 57 and 70000
    or substring(png from 1 for 25) <> decode('89504e470d0a1a0a0000000d49484452000000800000008008', 'hex')
    or substring(png from total - 11 for 12) <> decode('0000000049454e44ae426082', 'hex') then
    return false;
  end if;
  if get_byte(png, 25) not in (0, 2, 3, 4, 6) or get_byte(png, 26) <> 0
    or get_byte(png, 27) <> 0 or get_byte(png, 28) not in (0, 1) then
    return false;
  end if;
  while position_at + 11 <= total and chunk_count < 128 loop
    chunk_count := chunk_count + 1;
    chunk_size := get_byte(png, position_at - 1)::bigint * 16777216 + get_byte(png, position_at) * 65536
      + get_byte(png, position_at + 1) * 256 + get_byte(png, position_at + 2);
    if chunk_size > total - position_at - 11 then
      return false;
    end if;
    chunk_type := encode(substring(png from position_at + 4 for 4), 'hex');
    if chunk_type = '49484452' then  -- IHDR
      if position_at <> 9 or chunk_size <> 13 then return false; end if;
    elsif chunk_type = '49444154' then  -- IDAT
      has_data := has_data or chunk_size > 0;
    elsif chunk_type = '49454e44' then  -- IEND
      return has_data and chunk_size = 0 and position_at + 11 = total;
    elsif chunk_type not in ('504c5445', '74524e53', '73524742', '67414d41', '6348524d', '70485973', '69434350') then
      return false;
    end if;
    position_at := position_at + 12 + chunk_size::integer;
  end loop;
  return false;
end;
$$;

create table team_private.member_avatars (
  workspace_id uuid not null,
  user_id uuid not null,
  png bytea not null check (team_private.valid_profile_png(png)),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id)
    references public.workspace_members (workspace_id, user_id) on delete cascade
);
alter table team_private.member_avatars enable row level security;
revoke all on team_private.member_avatars from public, anon, authenticated, service_role;
revoke all on function team_private.valid_profile_png(bytea) from public, anon, authenticated;

create function public.team_profile_avatars(target_workspace uuid)
returns table (user_id uuid, png_base64 text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, false) then
    raise exception 'Profile photo access denied' using errcode = '42501';
  end if;
  return query
    select avatar.user_id, replace(encode(avatar.png, 'base64'), E'\n', '')
    from team_private.member_avatars avatar where avatar.workspace_id = target_workspace;
end;
$$;

create function public.team_set_profile_avatar(target_workspace uuid, png_base64 text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  image_png bytea;
begin
  perform 1 from public.workspace_members member
    where member.workspace_id = target_workspace and member.user_id = actor for key share;
  if not found then
    raise exception 'Profile photo access denied' using errcode = '42501';
  end if;
  if png_base64 is null then
    delete from team_private.member_avatars avatar where avatar.workspace_id = target_workspace and avatar.user_id = actor;
    return;
  end if;
  if octet_length(png_base64) > 93336 or length(png_base64) % 4 <> 0 or png_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'Invalid profile PNG' using errcode = '22023';
  end if;
  image_png := decode(png_base64, 'base64');
  if not team_private.valid_profile_png(image_png) then
    raise exception 'Invalid profile PNG' using errcode = '22023';
  end if;
  insert into team_private.member_avatars (workspace_id, user_id, png)
  values (target_workspace, actor, image_png)
  on conflict (workspace_id, user_id) do update set png = excluded.png;
end;
$$;

revoke all on function public.team_profile_avatars(uuid) from public, anon, authenticated;
grant execute on function public.team_profile_avatars(uuid) to authenticated;
revoke all on function public.team_set_profile_avatar(uuid, text) from public, anon, authenticated;
grant execute on function public.team_set_profile_avatar(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
