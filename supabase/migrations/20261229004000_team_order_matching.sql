-- Siparişi teklifle eşleştirme ve "satış say / sayma" ekip kararı.
-- Alanlar team_orders'ta zaten var (quote_id, matched_*, counted*); burada nasıl eşleştiği
-- bilgisi ve iki yazma işlevi ekleniyor. Yalnızca sahip ve düzenleyici üyeler yazabilir.
begin;

alter table public.team_orders
  add column match_method text check (match_method in ('coupon', 'suggested', 'manual'));

-- target_quote null ise eşleşme kaldırılır.
create function public.team_match_order(
  target_workspace uuid, target_order bigint, target_quote uuid, method text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  saved jsonb;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Order match access denied' using errcode = '42501';
  end if;
  if target_order is null or (target_quote is null) <> (method is null)
    or (method is not null and method not in ('coupon', 'suggested', 'manual')) then
    raise exception 'Invalid order match' using errcode = '22023';
  end if;
  if target_quote is not null and not exists (
    select 1 from public.team_quotes q
    where q.workspace_id = target_workspace and q.id = target_quote and q.deleted_at is null
  ) then
    raise exception 'Quote not found' using errcode = 'PT404';
  end if;
  update public.team_orders o set
    quote_id = target_quote, match_method = method,
    matched_by = case when target_quote is null then null else auth.uid() end,
    matched_at = case when target_quote is null then null else clock_timestamp() end
  where o.workspace_id = target_workspace and o.remote_id = target_order
  returning jsonb_build_object('remote_id', o.remote_id, 'quote_id', o.quote_id, 'match_method', o.match_method)
  into saved;
  if saved is null then
    raise exception 'Order not found' using errcode = 'PT404';
  end if;
  return saved;
end;
$$;

-- decision: true = satış say, false = sayma, null = kurala bırak.
create function public.team_count_order(target_workspace uuid, target_order bigint, decision boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  saved jsonb;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Order decision access denied' using errcode = '42501';
  end if;
  update public.team_orders o set
    counted = decision,
    counted_by = case when decision is null then null else auth.uid() end,
    counted_at = case when decision is null then null else clock_timestamp() end
  where o.workspace_id = target_workspace and o.remote_id = target_order
  returning jsonb_build_object('remote_id', o.remote_id, 'counted', o.counted) into saved;
  if saved is null then
    raise exception 'Order not found' using errcode = 'PT404';
  end if;
  return saved;
end;
$$;

revoke all on function public.team_match_order(uuid, bigint, uuid, text),
  public.team_count_order(uuid, bigint, boolean) from public, anon;
grant execute on function public.team_match_order(uuid, bigint, uuid, text),
  public.team_count_order(uuid, bigint, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
