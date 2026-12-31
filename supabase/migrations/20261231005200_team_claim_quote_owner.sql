-- Müşteri takip işleri teklif sahibine gider (Kanzo #560).
-- Kuyrukta teklif için ayrı iş türü yok: teklif takibi kişi işi (`contact`) olarak gelir.
-- Kişinin açık (taslak ya da gönderilmiş) tekliflerinden en yenisinin sahibi, o kişinin işinde
-- önceliklidir: iş başkasına verilmez, sahibi pay alırken listesinin başına gelir.
--
-- Ayırma yalnızca işi gerçekten alabilecek sahip için geçerlidir: düzenleme yetkisi olan,
-- satış işi alan, günlük sayısı sıfırdan büyük ve son üç günde en az bir iş almış üye.
-- Aksi halde (izin, rol değişimi, ayrılmış üye) müşteri sahipsiz kalmasın diye iş serbesttir.
begin;

create or replace function public.team_claim_today(target_workspace uuid, target_day date, candidates jsonb)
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
  own_refs text[] := '{}';
  other_refs text[] := '{}';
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

  -- Kişi adaylarının teklif sahipleri: bu üyeninkiler ve işi alabilecek başka üyeninkiler.
  with contact_refs as (
    select distinct c->>'reference' as reference
    from jsonb_array_elements(candidates) c
    where c->>'kind' = 'contact'
      and c->>'reference' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  ), owners as (
    select r.reference, (
      select q.owner_id from public.team_quotes q
      where q.workspace_id = target_workspace and q.contact_id = r.reference::uuid
        and q.deleted_at is null and q.owner_id is not null and q.status in ('draft', 'sent')
      order by coalesce(q.sent_at, q.created_at) desc, q.id
      limit 1
    ) as owner_id
    from contact_refs r
  )
  select
    coalesce(array_agg(o.reference) filter (where o.owner_id = actor_id), '{}'),
    coalesce(array_agg(o.reference) filter (where o.owner_id <> actor_id
      and m.role in ('owner', 'editor') and m.task_role in ('sales', 'all') and m.daily_tasks > 0
      and exists (
        select 1 from public.team_today_assignments a
        where a.workspace_id = target_workspace and a.user_id = o.owner_id
          and a.day between target_day - 3 and target_day
      )), '{}')
  into own_refs, other_refs
  from owners o
  left join public.workspace_members m on m.workspace_id = target_workspace and m.user_id = o.owner_id
  where o.owner_id is not null;

  if jsonb_array_length(candidates) > 0 then
    delete from public.team_today_assignments a
    where a.workspace_id = target_workspace and a.day = target_day and a.user_id = actor_id
      and not exists (
        select 1 from jsonb_array_elements(candidates) c
        where c->>'kind' = a.kind and c->>'reference' = a.reference
      );
    -- Bu üyenin elinde olup teklif sahibine ayrılan, henüz yapılmamış kişi işleri bırakılır.
    delete from public.team_today_assignments a
    where a.workspace_id = target_workspace and a.day = target_day and a.user_id = actor_id
      and a.kind = 'contact' and a.reference = any(other_refs)
      and not exists (
        select 1 from jsonb_array_elements(candidates) c
        where c->>'kind' = 'contact' and c->>'reference' = a.reference
          and coalesce((c->>'done')::boolean, false)
      );
  end if;

  select count(*) into held from public.team_today_assignments a
  where a.workspace_id = target_workspace and a.day = target_day and a.user_id = actor_id;

  for item in
    select c.entry->>'kind' as kind, c.entry->>'reference' as reference
    from jsonb_array_elements(candidates) with ordinality as c(entry, ord)
    where (member_track = 'all' or c.entry->>'track' = member_track)
      and not coalesce((c.entry->>'done')::boolean, false)
      and not (c.entry->>'kind' = 'contact' and c.entry->>'reference' = any(other_refs))
    order by (c.entry->>'kind' = 'contact' and c.entry->>'reference' = any(own_refs)) desc, c.ord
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
    ), '[]'::jsonb),
    -- Teklif sahibine ayrıldığı için bu üyeye verilmeyen kişi işleri.
    'reserved', coalesce((
      select jsonb_agg(jsonb_build_object('kind', 'contact', 'reference', r)) from unnest(other_refs) as r
    ), '[]'::jsonb)
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
