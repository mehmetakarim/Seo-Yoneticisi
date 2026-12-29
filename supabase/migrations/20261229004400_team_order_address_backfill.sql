-- Adres alanları siparişlere sonradan eklendi; önceki siparişlerin adresi boş kaldı.
-- 1) Sipariş notu yeniden işlemede ikinci kez yazılmasın diye işlev güncellenir.
-- 2) Tek seferlik: bütün siparişler yeniden alınacak ve kişi kartlarına yeniden işlenecek şekilde
--    işaretlenir. Bir sonraki eşitleme son bir yılın siparişlerini adresleriyle yeniden alır;
--    kişi kartlarında yalnızca boş alanlar dolar, notlar tekrarlanmaz.
begin;

create or replace function public.team_apply_order_contacts(target_workspace uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  item record;
  card public.team_contacts;
  profile jsonb;
  next_phone text;
  next_company text;
  address text;
  total integer := 0;
  -- Bu çalışmada eklenen kişiler: aynı müşterinin ikinci siparişi yeni bir kişi daha açmasın.
  created jsonb := '{}'::jsonb;
  new_id uuid;
  order_note text;
begin
  perform team_private.require_service_role();
  for item in
    -- Kişi anahtarları bir kez hesaplanır; sipariş başına düzenli ifade çalıştırılmaz.
    with keys as materialized (
      select c.id, lower(c.email) as email, team_private.phone_key(c.phone) as phone, c.updated_at
      from public.team_contacts c where c.workspace_id = target_workspace and not c.archived
    ), pending as materialized (
      select o.*, team_private.phone_key(o.customer_phone) as phone_key, team_private.order_is_sale(o) as is_sale
      from public.team_orders o
      where o.workspace_id = target_workspace and o.contact_applied_at is null
        and o.status not in ('deleted', 'cancelled') and o.ordered_at > now() - interval '400 days'
    )
    select p.*, coalesce(
      (select q.contact_id from public.team_quotes q join keys k on k.id = q.contact_id
        where q.workspace_id = target_workspace and q.id = p.quote_id),
      (select k.id from keys k where p.customer_email <> '' and k.email = p.customer_email
        order by k.updated_at desc limit 1),
      (select k.id from keys k where p.phone_key <> '' and k.phone = p.phone_key
        order by k.updated_at desc limit 1)
    ) as target_contact
    from pending p
    order by p.ordered_at
  loop
    exit when total >= 200;
    if item.target_contact is null then
      -- Kişiler'de olmayan müşteri: satış sayılan siparişle birlikte "site müşterisi" olarak eklenir.
      continue when not item.is_sale or (item.customer_email = '' and item.phone_key = '');
      new_id := coalesce(
        case when item.customer_email <> '' then (created->>('e:' || item.customer_email))::uuid end,
        case when item.phone_key <> '' then (created->>('p:' || item.phone_key))::uuid end);
      if new_id is null then
        insert into public.team_contacts (workspace_id, name, company, email, phone, channel)
        values (target_workspace,
          left(coalesce(nullif(trim(item.customer_name), ''), nullif(trim(item.billing_name), ''),
            nullif(item.customer_email, ''), item.customer_phone), 200),
          case when item.billing_tax_no ~ '^\d{10}$' then item.billing_name else '' end,
          item.customer_email, item.customer_phone, 'site müşterisi')
        returning id into new_id;
      end if;
      if item.customer_email <> '' then created := created || jsonb_build_object('e:' || item.customer_email, new_id); end if;
      if item.phone_key <> '' then created := created || jsonb_build_object('p:' || item.phone_key, new_id); end if;
      item.target_contact := new_id;
    end if;
    select c.* into card from public.team_contacts c
    where c.workspace_id = target_workspace and c.id = item.target_contact for update;
    if not found then continue; end if;

    next_phone := case when card.phone = '' then item.customer_phone else card.phone end;
    -- Vergi numarası 10 haneli ise fatura adı firma adıdır.
    next_company := case when card.company = '' and item.billing_tax_no ~ '^\d{10}$' then item.billing_name else card.company end;
    address := trim(both ' ,' from concat_ws(', ', nullif(item.billing_address, ''), nullif(item.billing_city, '')));
    profile := card.sales_profile;
    if coalesce(profile->>'address', '') = '' and address <> '' then
      profile := profile || jsonb_build_object('address', address);
    end if;
    if coalesce(profile->>'postal_code', '') = '' and item.billing_zip <> '' then
      profile := profile || jsonb_build_object('postal_code', item.billing_zip);
    end if;
    if coalesce(jsonb_array_length(case when jsonb_typeof(profile->'customer_types') = 'array'
        then profile->'customer_types' end), 0) = 0 then
      profile := profile || jsonb_build_object('customer_types',
        jsonb_build_array(case when item.billing_tax_no ~ '^\d{10}$' then 'corporate' else 'individual' end));
    end if;
    if coalesce(profile->>'payment_preference', '') = '' and item.payment_type in ('Havale', 'Kredi Kartı') then
      profile := profile || jsonb_build_object('payment_preference',
        case item.payment_type when 'Havale' then 'transfer' else 'card' end);
    end if;
    if next_phone is distinct from card.phone or next_company is distinct from card.company
      or profile is distinct from card.sales_profile then
      update public.team_contacts c set phone = next_phone, company = next_company, sales_profile = profile,
        revision = c.revision + 1
      where c.workspace_id = target_workspace and c.id = card.id;
    end if;

    -- Aldığı ürünler "İlgilendiği ürünler"e eklenir (yalnızca ortak katalogdaki ürünler).
    insert into public.team_contact_products (workspace_id, contact_id, sku, at)
    select target_workspace, card.id, k.sku, coalesce(item.ordered_at, now())
    from (select distinct i.sku from public.team_order_items i
      where i.workspace_id = target_workspace and i.order_id = item.remote_id and i.sku <> '') line
    join public.team_catalog k on k.workspace_id = target_workspace and k.sku = line.sku
    on conflict do nothing;

    order_note := left(format('Siteden sipariş verdi (%s): %s — %s %s',
        coalesce(nullif(item.transaction_id, ''), item.remote_id::text),
        coalesce((select string_agg(i.name, ', ' order by i.line) from public.team_order_items i
          where i.workspace_id = target_workspace and i.order_id = item.remote_id and i.line <= 3), 'ürün bilgisi yok'),
        to_char(coalesce(item.final_amount, 0), 'FM999G999G990D00'), item.currency), 2000);
    -- Aynı sipariş yeniden işlenirse not ikinci kez yazılmaz.
    insert into public.team_contact_events (workspace_id, contact_id, at, kind, note)
    select target_workspace, card.id, coalesce(item.ordered_at, now()), 'note', order_note
    where not exists (select 1 from public.team_contact_events e
      where e.workspace_id = target_workspace and e.contact_id = card.id and e.kind = 'note' and e.note = order_note);

    update public.team_orders o set contact_id = card.id, contact_applied_at = clock_timestamp()
    where o.workspace_id = target_workspace and o.remote_id = item.remote_id;
    total := total + 1;
  end loop;
  return total;
end;
$$;

update public.team_orders set remote_updated_at = null, contact_applied_at = null;

notify pgrst, 'reload schema';
commit;
