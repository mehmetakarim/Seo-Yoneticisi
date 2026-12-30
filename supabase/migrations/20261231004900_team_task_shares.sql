-- Görevlerin kişiye dağıtımı (Kanzo insidemanager#523).
-- Bugüne kadar Görevler listesi çalışma alanı için tek ve ortaktı: iki kişi aynı sepeti
-- arayabiliyordu. Artık her üye o gün için rolüne uyan işlerden kendi payını alır; bir iş
-- aynı gün yalnızca bir kişiye düşer.
--
-- * `workspace_members.task_role`  : satış (sepet, müşteri) · içerik (ürün, fiyat, içerik, SEO) · ikisi de
-- * `workspace_members.daily_tasks`: o üyenin günlük iş sayısı (varsayılan 15)
-- * `team_today_assignments`       : gün + iş → üye. Satır eklenince iş o gün o üyenindir.
--
-- Pay alma istemciden başlar: üye Görevler'i açınca aday işlerini değer sırasıyla gönderir,
-- `team_claim_today` henüz kimseye verilmemiş olanları günlük sayısı dolana kadar ona yazar.

begin;

alter table public.workspace_members
  add column task_role text not null default 'all' check (task_role in ('sales', 'content', 'all')),
  add column daily_tasks integer not null default 15 check (daily_tasks between 0 and 60);

create table public.team_today_assignments (
  workspace_id uuid not null references public.workspaces(id),
  day date not null,
  kind text not null check (kind in ('product', 'page', 'contact', 'query', 'cart', 'cost')),
  reference text not null check (trim(reference) <> '' and octet_length(reference) <= 2048),
  user_id uuid not null,
  assigned_at timestamptz not null default now(),
  primary key (workspace_id, day, kind, reference)
);
create index team_today_assignments_member on public.team_today_assignments (workspace_id, day, user_id);
alter table public.team_today_assignments enable row level security;
revoke all on public.team_today_assignments from public, anon, authenticated;
grant select on public.team_today_assignments to authenticated;
create policy read_today_assignments on public.team_today_assignments for select to authenticated
  using (team_private.can_access(workspace_id, false));

-- Adaylar değer sırasıyla gelir: [{ "kind", "reference", "track", "done" }],
-- track = 'sales' | 'content', done = bugün tamamlanmış mı.
-- İşlev üyenin rolüne uymayan ve tamamlanmış adayları atlar, kalanları günlük sayı dolana kadar
-- üyeye yazar. Üyenin o gün elinde olup artık aday olmayan (konusu kapanmış) işleri bırakılır ki
-- yerine yenisi alınabilsin; tamamlanan işler aday listesinde geldiği için bırakılmaz.
create function public.team_claim_today(target_workspace uuid, target_day date, candidates jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  today_utc date := (now() at time zone 'UTC')::date;
  member_track text;
  quota integer;
  held integer;
  item record;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Today write access denied' using errcode = '42501';
  end if;
  if target_day is null or target_day < today_utc - 1 or target_day > today_utc + 1
    or candidates is null or jsonb_typeof(candidates) <> 'array' or jsonb_array_length(candidates) > 400 then
    raise exception 'Invalid Today claim' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(candidates) c
    where jsonb_typeof(c) <> 'object'
      or c->>'kind' is null or c->>'kind' not in ('product', 'page', 'contact', 'query', 'cart', 'cost')
      or c->>'reference' is null or trim(c->>'reference') = '' or octet_length(c->>'reference') > 2048
      or c->>'track' is null or c->>'track' not in ('sales', 'content')
      or jsonb_typeof(coalesce(c->'done', 'false'::jsonb)) <> 'boolean'
  ) then
    raise exception 'Invalid Today claim' using errcode = '22023';
  end if;

  select m.task_role, m.daily_tasks into member_track, quota from public.workspace_members m
  where m.workspace_id = target_workspace and m.user_id = actor_id;

  -- Aynı çalışma alanında aynı gün için pay alma sırayla işlenir.
  perform pg_advisory_xact_lock(hashtextextended('today-claim:' || target_workspace::text || ':' || target_day::text, 0));

  if jsonb_array_length(candidates) > 0 then
    delete from public.team_today_assignments a
    where a.workspace_id = target_workspace and a.day = target_day and a.user_id = actor_id
      and not exists (
        select 1 from jsonb_array_elements(candidates) c
        where c->>'kind' = a.kind and c->>'reference' = a.reference
      );
  end if;

  select count(*) into held from public.team_today_assignments a
  where a.workspace_id = target_workspace and a.day = target_day and a.user_id = actor_id;

  for item in
    select c.entry->>'kind' as kind, c.entry->>'reference' as reference
    from jsonb_array_elements(candidates) with ordinality as c(entry, ord)
    where (member_track = 'all' or c.entry->>'track' = member_track)
      and not coalesce((c.entry->>'done')::boolean, false)
    order by c.ord
  loop
    exit when held >= quota;
    insert into public.team_today_assignments (workspace_id, day, kind, reference, user_id)
    values (target_workspace, target_day, item.kind, item.reference, actor_id)
    on conflict on constraint team_today_assignments_pkey do nothing;
    if found then held := held + 1; end if;
  end loop;

  return jsonb_build_object(
    'task_role', member_track,
    'daily_tasks', quota,
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object('kind', a.kind, 'reference', a.reference, 'user_id', a.user_id))
      from public.team_today_assignments a
      where a.workspace_id = target_workspace and a.day = target_day
    ), '[]'::jsonb)
  );
end;
$$;

-- Ekip takibi: her üyenin rolü, günlük sayısı ve o gün aldığı iş sayısı. Tamamlanan iş sayısını
-- istemci karar kayıtlarından sayar.
create function public.team_task_members(target_workspace uuid, target_day date)
returns table (user_id uuid, display_name text, member_role text, task_role text, daily_tasks integer, assigned integer)
language sql stable security definer set search_path = ''
as $$
  select u.id,
    left(coalesce(
      nullif(btrim(u.raw_user_meta_data->>'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Üye ' || left(u.id::text, 8)
    ), 80),
    m.role,
    m.task_role,
    m.daily_tasks,
    (select count(*)::integer from public.team_today_assignments a
      where a.workspace_id = m.workspace_id and a.day = target_day and a.user_id = m.user_id)
  from public.workspace_members m
  join auth.users u on u.id = m.user_id
  where m.workspace_id = target_workspace and team_private.can_access(target_workspace, false)
  order by 2, u.id;
$$;

-- Rolü ve günlük sayıyı yalnızca yönetici değiştirir.
create function public.team_set_member_tasks(
  target_workspace uuid, target_user uuid, next_task_role text, next_daily_tasks integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_private.is_workspace_owner(target_workspace) then
    raise exception 'Member management requires a workspace owner' using errcode = '42501';
  end if;
  if next_task_role is null or next_task_role not in ('sales', 'content', 'all')
    or next_daily_tasks is null or next_daily_tasks not between 0 and 60 then
    raise exception 'Invalid member task settings' using errcode = '22023';
  end if;
  update public.workspace_members set task_role = next_task_role, daily_tasks = next_daily_tasks
  where workspace_id = target_workspace and user_id = target_user;
  if not found then
    raise exception 'Workspace member not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.team_claim_today(uuid, date, jsonb),
  public.team_task_members(uuid, date),
  public.team_set_member_tasks(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.team_claim_today(uuid, date, jsonb),
  public.team_task_members(uuid, date),
  public.team_set_member_tasks(uuid, uuid, text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
