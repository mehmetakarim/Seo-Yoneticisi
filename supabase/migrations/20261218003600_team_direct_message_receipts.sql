-- Birebir mesajlarda iletildi / okundu bilgisi.
-- `delivered_at`: alıcının uygulaması mesajı aldı. `read_at`: alıcı konuşmayı açıp mesajı gördü.
-- Yalnızca alıcı, kendisine gelen mesajları işaretleyebilir; zamanlar bir kez yazılır, geri alınmaz.
-- Güncellemeler Realtime yayınıyla göndericiye ulaşır (tablo zaten `supabase_realtime` yayınında).
begin;

alter table public.team_direct_messages
  add column delivered_at timestamptz,
  add column read_at timestamptz,
  add constraint team_direct_messages_receipt_order check (
    (read_at is null or delivered_at is not null) and (delivered_at is null or delivered_at >= created_at)
  );

create index team_direct_messages_unacknowledged on public.team_direct_messages
  (workspace_id, recipient_id, sender_id, created_at, id) where read_at is null;

-- `target_sender` boşsa (yalnızca iletildi için) tüm göndericilerden gelen mesajlar işaretlenir.
-- `through_message` alıcıya gelmiş bir mesaj olmalı; ona kadar (dahil) olan mesajlar işaretlenir.
create function public.team_mark_direct_messages(
  target_workspace uuid, target_sender uuid, through_message uuid, mark_read boolean
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  boundary public.team_direct_messages;
  changed integer;
  stamp timestamptz := clock_timestamp();
begin
  if actor_id is null or not team_private.can_access(target_workspace, false) then
    raise exception 'Direct message access denied' using errcode = '42501';
  end if;
  if through_message is null or mark_read is null or (mark_read and target_sender is null) then
    raise exception 'Invalid receipt' using errcode = '22023';
  end if;
  select * into boundary from public.team_direct_messages d
  where d.id = through_message and d.workspace_id = target_workspace and d.recipient_id = actor_id
    and (target_sender is null or d.sender_id = target_sender);
  if not found then
    raise exception 'Invalid receipt' using errcode = '22023';
  end if;

  update public.team_direct_messages d set
    delivered_at = coalesce(d.delivered_at, greatest(stamp, d.created_at)),
    read_at = case when mark_read then coalesce(d.read_at, greatest(stamp, d.created_at)) else d.read_at end
  where d.workspace_id = target_workspace and d.recipient_id = actor_id
    and (target_sender is null or d.sender_id = target_sender)
    and (d.created_at, d.id) <= (boundary.created_at, boundary.id)
    and (d.delivered_at is null or (mark_read and d.read_at is null));
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.team_mark_direct_messages(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.team_mark_direct_messages(uuid,uuid,uuid,boolean) to authenticated;

commit;
