-- Toplu teklif sahibi ataması (Kanzo #559). Sahip alanından önce oluşmuş binlerce teklif
-- tek tek atanamaz; istemci süzülen teklifleri 200'lük gruplarla gönderir.
begin;

create or replace function public.team_set_quotes_owner(
  target_workspace uuid, target_quotes uuid[], next_owner uuid
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  changed integer;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Quote write access denied' using errcode = '42501';
  end if;
  if target_quotes is null or cardinality(target_quotes) not between 1 and 200 then
    raise exception 'Between 1 and 200 quotes can be assigned at once' using errcode = '22023';
  end if;
  if next_owner is not null and not exists (select 1 from public.workspace_members m
      where m.workspace_id = target_workspace and m.user_id = next_owner) then
    raise exception 'Quote owner must be a workspace member' using errcode = '22023';
  end if;
  -- Silinmiş ya da zaten o kişide olan teklif atlanır; dönen sayı gerçekten değişenlerdir.
  update public.team_quotes q set owner_id = next_owner, revision = q.revision + 1
  where q.workspace_id = target_workspace and q.id = any(target_quotes) and q.deleted_at is null
    and q.owner_id is distinct from next_owner;
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.team_set_quotes_owner(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.team_set_quotes_owner(uuid, uuid[], uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
