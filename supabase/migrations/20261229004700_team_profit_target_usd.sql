-- Yönetim Ekranı hedefi TL ciro değil, aylık USD kârdır (fiyat ve maliyetler USD tutuluyor).
-- 20261229004600 ile gelen sütun yeniden adlandırılır; TL olarak girilmiş eski değer USD kâr
-- hedefi olarak anlamsız olduğu için boşaltılır ve hedef ekrandan yeniden girilir.
begin;

alter table public.team_sales_targets rename column monthly_revenue to monthly_profit_usd;
update public.team_sales_targets set monthly_profit_usd = null;

create or replace function public.team_set_sales_target(target_workspace uuid, monthly numeric)
returns numeric
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Sales target access denied' using errcode = '42501';
  end if;
  if monthly is not null and (monthly < 0 or monthly >= 1e12) then
    raise exception 'Invalid sales target' using errcode = '22023';
  end if;
  insert into public.team_sales_targets (workspace_id, monthly_profit_usd, updated_by, updated_at)
  values (target_workspace, monthly, auth.uid(), clock_timestamp())
  on conflict (workspace_id) do update set
    monthly_profit_usd = excluded.monthly_profit_usd, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return monthly;
end;
$$;

notify pgrst, 'reload schema';
commit;
