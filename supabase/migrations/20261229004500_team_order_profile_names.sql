-- Kişi kartında müşteri profilinin adı, soyadı ve ülke kodu da siparişten doldurulur;
-- sipariş notundaki tutar Türkçe biçimde (13.583,26) yazılır.
-- Yeni alanlar önceki siparişlerde boş olduğu için bütün siparişler bir kez daha yeniden alınır.
begin;

alter table public.team_orders
  add column customer_first_name text not null default '',
  add column customer_last_name text not null default '',
  add column billing_country text not null default '';

create or replace function public.team_ingest_sales(target_workspace uuid, source text, payload jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  written integer := 0;
begin
  perform team_private.require_service_role();
  if target_workspace is null or source is null
    or source not in ('orders', 'abandoned_orders', 'abandoned_carts')
    or payload is null or jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) > 100 then
    raise exception 'Invalid sales payload' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspaces w where w.id = target_workspace) then
    raise exception 'Unknown workspace' using errcode = '22023';
  end if;

  if source = 'orders' then
    insert into public.team_orders as o (
      workspace_id, remote_id, transaction_id, status, payment_status, payment_type, currency, currency_rates,
      amount, tax_amount, coupon_discount, promotion_discount, shipping_amount, general_amount, final_amount,
      customer_name, customer_first_name, customer_last_name, customer_email, customer_phone, member_id, member_group,
      billing_name, billing_tax_no, billing_tax_office, billing_city, billing_address, billing_zip, shipping_address,
      billing_country, source, item_count, ordered_at, remote_updated_at, synced_at)
    select target_workspace, r.remote_id, coalesce(r.transaction_id, ''), coalesce(r.status, ''),
      coalesce(r.payment_status, ''), coalesce(r.payment_type, ''), coalesce(r.currency, ''), r.currency_rates,
      r.amount, r.tax_amount, r.coupon_discount, r.promotion_discount, r.shipping_amount, r.general_amount, r.final_amount,
      coalesce(r.customer_name, ''), coalesce(r.customer_first_name, ''), coalesce(r.customer_last_name, ''),
      coalesce(r.customer_email, ''), coalesce(r.customer_phone, ''), r.member_id,
      coalesce(r.member_group, ''), coalesce(r.billing_name, ''), coalesce(r.billing_tax_no, ''),
      coalesce(r.billing_tax_office, ''), coalesce(r.billing_city, ''), coalesce(r.billing_address, ''),
      coalesce(r.billing_zip, ''), coalesce(r.shipping_address, ''), coalesce(r.billing_country, ''),
      coalesce(r.source, ''), r.item_count,
      r.ordered_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      remote_id bigint, transaction_id text, status text, payment_status text, payment_type text, currency text,
      currency_rates jsonb, amount numeric, tax_amount numeric, coupon_discount numeric, promotion_discount numeric,
      shipping_amount numeric, general_amount numeric, final_amount numeric, customer_name text,
      customer_first_name text, customer_last_name text, billing_country text, customer_email text,
      customer_phone text, member_id bigint, member_group text, billing_name text, billing_tax_no text,
      billing_tax_office text, billing_city text, billing_address text, billing_zip text, shipping_address text,
      source text, item_count integer,
      ordered_at timestamptz, remote_updated_at timestamptz)
    on conflict (workspace_id, remote_id) do update set
      transaction_id = excluded.transaction_id, status = excluded.status, payment_status = excluded.payment_status,
      payment_type = excluded.payment_type, currency = excluded.currency, currency_rates = excluded.currency_rates,
      amount = excluded.amount, tax_amount = excluded.tax_amount, coupon_discount = excluded.coupon_discount,
      promotion_discount = excluded.promotion_discount, shipping_amount = excluded.shipping_amount,
      general_amount = excluded.general_amount, final_amount = excluded.final_amount,
      customer_name = excluded.customer_name, customer_first_name = excluded.customer_first_name,
      customer_last_name = excluded.customer_last_name, billing_country = excluded.billing_country,
      customer_email = excluded.customer_email, customer_phone = excluded.customer_phone, member_id = excluded.member_id, member_group = excluded.member_group,
      billing_name = excluded.billing_name, billing_tax_no = excluded.billing_tax_no,
      billing_tax_office = excluded.billing_tax_office, billing_city = excluded.billing_city,
      billing_address = excluded.billing_address, billing_zip = excluded.billing_zip,
      shipping_address = excluded.shipping_address,
      source = excluded.source, item_count = excluded.item_count, ordered_at = excluded.ordered_at,
      remote_updated_at = excluded.remote_updated_at, synced_at = excluded.synced_at;
    get diagnostics written = row_count;

    delete from public.team_order_items i
    using jsonb_to_recordset(payload) as r(remote_id bigint, items jsonb)
    where i.workspace_id = target_workspace and i.order_id = r.remote_id and jsonb_typeof(r.items) = 'array';

    insert into public.team_order_items (
      workspace_id, order_id, line, remote_id, sku, name, qty, unit_price, currency, tax_rate, discount)
    select target_workspace, r.remote_id, l.line::integer, it.remote_id, coalesce(it.sku, ''), coalesce(it.name, ''),
      it.qty, it.unit_price, coalesce(it.currency, ''), it.tax_rate, it.discount
    from jsonb_to_recordset(payload) as r(remote_id bigint, items jsonb)
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end
    ) with ordinality as l(item, line)
    cross join lateral jsonb_to_record(l.item) as it(
      remote_id bigint, sku text, name text, qty numeric, unit_price numeric, currency text,
      tax_rate numeric, discount numeric);
  else
    insert into public.team_abandoned as a (
      workspace_id, kind, session_id, customer_name, customer_email, customer_phone, member_id, amount, cart_id, items,
      mail_sent, started_at, remote_updated_at, synced_at)
    select target_workspace, case when source = 'abandoned_orders' then 'order' else 'cart' end, r.session_id,
      coalesce(r.customer_name, ''), coalesce(r.customer_email, ''), coalesce(r.customer_phone, ''), r.member_id, r.amount, r.cart_id,
      case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end,
      r.mail_sent, r.started_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      session_id text, customer_name text, customer_email text, customer_phone text, member_id bigint, amount numeric, cart_id bigint,
      items jsonb, mail_sent boolean, started_at timestamptz, remote_updated_at timestamptz)
    on conflict (workspace_id, kind, session_id) do update set
      customer_name = excluded.customer_name, customer_email = excluded.customer_email,
      -- Sepet okunamadığında telefon boş gelir; eldeki numara silinmesin.
      customer_phone = coalesce(nullif(excluded.customer_phone, ''), a.customer_phone),
      member_id = excluded.member_id, amount = excluded.amount, cart_id = excluded.cart_id, items = excluded.items,
      mail_sent = excluded.mail_sent, started_at = excluded.started_at,
      remote_updated_at = excluded.remote_updated_at, synced_at = excluded.synced_at;
    get diagnostics written = row_count;
  end if;
  return written;
end;
$$;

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
  order_ref text;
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
    if coalesce(profile->>'first_name', '') = '' and coalesce(profile->>'last_name', '') = ''
      and item.customer_first_name <> '' then
      profile := profile || jsonb_build_object('first_name', item.customer_first_name, 'last_name', item.customer_last_name);
    end if;
    if coalesce(profile->>'country_code', '') = '' and item.billing_country <> '' then
      profile := profile || jsonb_build_object('country_code', item.billing_country);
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

    order_ref := format('Siteden sipariş verdi (%s):', coalesce(nullif(item.transaction_id, ''), item.remote_id::text));
    order_note := left(format('%s %s — %s %s', order_ref,
        coalesce((select string_agg(i.name, ', ' order by i.line) from public.team_order_items i
          where i.workspace_id = target_workspace and i.order_id = item.remote_id and i.line <= 3), 'ürün bilgisi yok'),
        translate(to_char(coalesce(item.final_amount, 0), 'FM999G999G990D00'), ',.', '.,'), item.currency), 2000);
    -- Aynı siparişin notu (biçimi değişmiş olsa da) ikinci kez yazılmaz.
    insert into public.team_contact_events (workspace_id, contact_id, at, kind, note)
    select target_workspace, card.id, coalesce(item.ordered_at, now()), 'note', order_note
    where not exists (select 1 from public.team_contact_events e
      where e.workspace_id = target_workspace and e.contact_id = card.id and e.kind = 'note'
        and left(e.note, length(order_ref)) = order_ref);

    update public.team_orders o set contact_id = card.id, contact_applied_at = clock_timestamp()
    where o.workspace_id = target_workspace and o.remote_id = item.remote_id;
    total := total + 1;
  end loop;
  return total;
end;
$$;

-- Bugün otomatik yazılan sipariş notları eski tutar biçimiyle kaldı; silinir ve yeniden işleme
-- sırasında Türkçe biçimle bir kez daha yazılır. Yalnızca bu otomasyonun yazdığı notlar etkilenir.
delete from public.team_contact_events e
where e.kind = 'note' and e.note like 'Siteden sipariş verdi (%):%';

update public.team_orders set remote_updated_at = null, contact_applied_at = null;

notify pgrst, 'reload schema';
commit;
