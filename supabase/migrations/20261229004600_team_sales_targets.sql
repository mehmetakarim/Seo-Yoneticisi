-- Yönetim Ekranı: çalışma alanının aylık ciro hedefi (TL, KDV dahil).
-- Bütün üyeler okur; yalnızca sahip ve düzenleyici üyeler işlevle yazar. null = hedef yok.
begin;

create table public.team_sales_targets (
  workspace_id uuid primary key references public.workspaces(id),
  monthly_revenue numeric check (monthly_revenue is null or (monthly_revenue >= 0 and monthly_revenue < 1e12)),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.team_sales_targets enable row level security;
revoke all on public.team_sales_targets from public, anon, authenticated;
grant select on public.team_sales_targets to authenticated;
create policy read_sales_targets on public.team_sales_targets for select to authenticated
  using (team_private.can_access(workspace_id, false));

create function public.team_set_sales_target(target_workspace uuid, monthly numeric)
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
  insert into public.team_sales_targets (workspace_id, monthly_revenue, updated_by, updated_at)
  values (target_workspace, monthly, auth.uid(), clock_timestamp())
  on conflict (workspace_id) do update set
    monthly_revenue = excluded.monthly_revenue, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return monthly;
end;
$$;

revoke all on function public.team_set_sales_target(uuid, numeric) from public, anon;
grant execute on function public.team_set_sales_target(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
