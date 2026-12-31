-- Teklif sahibi (Kanzo #559). Uygulamadan açılan teklif açan kişiye yazılır; düzenleme
-- yetkisi olan herkes sahibi değiştirebilir. Eski teklifler sahipsiz kalır.
begin;

-- auth.users'a yabancı anahtar yok: "on delete set null" revizyon tetikleyicisine takılır
-- ve hesap silmeyi engellerdi. Çalışma alanından ayrılan üyenin teklifleri adıyla değil
-- "eski üye" olarak görünür, yeniden atanabilir.
alter table public.team_quotes add column if not exists owner_id uuid;
create index if not exists team_quotes_owner on public.team_quotes(workspace_id, owner_id)
  where deleted_at is null;

-- Sütun bazlı insert yetkisi owner_id'yi kapsamıyor; istemci sahibi kendi yazamaz.
-- Yalnızca yeni taslak sahiplenilir: yedekten ya da içe aktarmadan gelen eski kayıtlar
-- (revizyonu ilerlemiş ya da kapanmış) içe aktaran kişiye yazılmaz.
create or replace function team_private.default_quote_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id is null and new.revision = 1 and new.status = 'draft' and auth.uid() is not null
    and exists (select 1 from public.workspace_members m
      where m.workspace_id = new.workspace_id and m.user_id = auth.uid()) then
    new.owner_id := auth.uid();
  end if;
  return new;
end;
$$;
revoke all on function team_private.default_quote_owner() from public, anon, authenticated;

drop trigger if exists team_quotes_default_owner on public.team_quotes;
create trigger team_quotes_default_owner before insert on public.team_quotes
for each row execute function team_private.default_quote_owner();

-- Sahip değişimi de bir revizyondur: diğer cihazlar teklifi revizyon farkıyla yeniler.
create or replace function public.team_set_quote_owner(
  target_workspace uuid, target_quote uuid, next_owner uuid
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  saved_revision integer;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  if next_owner is not null and not exists (select 1 from public.workspace_members m
      where m.workspace_id = target_workspace and m.user_id = next_owner) then
    raise exception 'Quote owner must be a workspace member' using errcode = '22023';
  end if;
  update public.team_quotes q set owner_id = next_owner, revision = q.revision + 1
  where q.workspace_id = target_workspace and q.id = target_quote and q.deleted_at is null
    and q.owner_id is distinct from next_owner
  returning q.revision into saved_revision;
  if not found then
    select q.revision into saved_revision from public.team_quotes q
    where q.workspace_id = target_workspace and q.id = target_quote and q.deleted_at is null;
    if not found then
      raise exception 'Quote not found' using errcode = 'P0002';
    end if;
  end if;
  return saved_revision;
end;
$$;

revoke all on function public.team_set_quote_owner(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_set_quote_owner(uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
