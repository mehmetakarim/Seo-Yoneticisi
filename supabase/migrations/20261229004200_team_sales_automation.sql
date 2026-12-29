-- Sipariş eşitlemesi kendiliğinden çalışır: zamanlanmış toplayıcı siparişleri alır, kuponla gelen
-- siparişi teklifine bağlar ve siparişi veren kişi Kişiler'de kayıtlıysa kartını tamamlar.
-- Kişi kartında yalnızca BOŞ alanlar doldurulur; ekibin yazdığı bilginin üzerine yazılmaz.
begin;

alter table public.team_orders
  add column billing_address text not null default '',
  add column billing_zip text not null default '',
  add column shipping_address text not null default '',
  -- Siparişin işlendiği kişi kartı; boşsa henüz eşleşen kişi yok.
  add column contact_id uuid,
  add column contact_applied_at timestamptz;
create index team_orders_contact_pending on public.team_orders (workspace_id, ordered_at)
  where contact_applied_at is null;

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
      customer_name, customer_email, customer_phone, member_id, member_group,
      billing_name, billing_tax_no, billing_tax_office, billing_city, billing_address, billing_zip, shipping_address,
      source, item_count, ordered_at, remote_updated_at, synced_at)
    select target_workspace, r.remote_id, coalesce(r.transaction_id, ''), coalesce(r.status, ''),
      coalesce(r.payment_status, ''), coalesce(r.payment_type, ''), coalesce(r.currency, ''), r.currency_rates,
      r.amount, r.tax_amount, r.coupon_discount, r.promotion_discount, r.shipping_amount, r.general_amount, r.final_amount,
      coalesce(r.customer_name, ''), coalesce(r.customer_email, ''), coalesce(r.customer_phone, ''), r.member_id,
      coalesce(r.member_group, ''), coalesce(r.billing_name, ''), coalesce(r.billing_tax_no, ''),
      coalesce(r.billing_tax_office, ''), coalesce(r.billing_city, ''), coalesce(r.billing_address, ''),
      coalesce(r.billing_zip, ''), coalesce(r.shipping_address, ''), coalesce(r.source, ''), r.item_count,
      r.ordered_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      remote_id bigint, transaction_id text, status text, payment_status text, payment_type text, currency text,
      currency_rates jsonb, amount numeric, tax_amount numeric, coupon_discount numeric, promotion_discount numeric,
      shipping_amount numeric, general_amount numeric, final_amount numeric, customer_name text, customer_email text,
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
      customer_name = excluded.customer_name, customer_email = excluded.customer_email,
      customer_phone = excluded.customer_phone, member_id = excluded.member_id, member_group = excluded.member_group,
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

-- Satış sayma kuralı (istemcideki `salesState` ile aynı): ekip kararı önce gelir; yoksa ödemesi
-- başarılı ve onaylanmış sipariş satıştır. personal_status_2 = mağazanın "Kargoya Verildi (Drop)" durumu.
create function team_private.order_is_sale(target public.team_orders)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(target.counted, target.payment_status = 'success' and target.status in
    ('approved', 'being_prepared', 'on_accumulation', 'fulfilled', 'delivered', 'personal_status_2'))
$$;

create function team_private.coupon_key(value text)
returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(value, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create function team_private.phone_key(value text)
returns text language sql immutable set search_path = '' as $$
  select case when length(regexp_replace(coalesce(value, ''), '\D', '', 'g')) >= 10
    then right(regexp_replace(value, '\D', '', 'g'), 10) else '' end
$$;

-- Kullanılmış kupon kodlarından, numarası bir teklife uyanları döndürür: [{code, quote}].
-- Eşleşmemiş kuponlu sipariş yoksa boş döner; toplayıcı o zaman IdeaSoft'a hiç sormaz.
create function public.team_coupon_quotes(target_workspace uuid, codes jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  perform team_private.require_service_role();
  if target_workspace is null or codes is null or jsonb_typeof(codes) <> 'array' or jsonb_array_length(codes) > 1000 then
    raise exception 'Invalid coupon list' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.team_orders o
    where o.workspace_id = target_workspace and o.quote_id is null and o.coupon_discount > 0
  ) then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'quote', q.id)), '[]'::jsonb) into result
  from (select distinct value as code from jsonb_array_elements_text(codes)) c
  join public.team_quotes q on q.workspace_id = target_workspace and q.deleted_at is null
    and q.status in ('sent', 'won', 'expired')
    and length(team_private.coupon_key(q.no)) >= 4
    and team_private.coupon_key(q.no) = team_private.coupon_key(c.code);
  return result;
end;
$$;

-- Kuponla gelen siparişleri teklifine bağlar: [{quote, orders: [kimlik…]}].
-- Yalnızca kupon indirimi olan ve henüz eşleşmemiş sipariş bağlanır. Sipariş satış sayılıyorsa
-- ve teklif hâlâ "gönderildi" ise teklif kazanıldı olur. Bağlanan sipariş sayısını döndürür.
create function public.team_apply_coupon_matches(target_workspace uuid, matches jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  pair record;
  linked public.team_orders;
  total integer := 0;
begin
  perform team_private.require_service_role();
  if target_workspace is null or matches is null or jsonb_typeof(matches) <> 'array' or jsonb_array_length(matches) > 200 then
    raise exception 'Invalid coupon matches' using errcode = '22023';
  end if;
  for pair in
    select (m->>'quote')::uuid as quote_id, (o.value)::bigint as order_id
    from jsonb_array_elements(matches) m
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(m->'orders') = 'array' then m->'orders' else '[]'::jsonb end) o
  loop
    update public.team_orders t set quote_id = pair.quote_id, match_method = 'coupon', matched_by = null,
      matched_at = clock_timestamp()
    where t.workspace_id = target_workspace and t.remote_id = pair.order_id and t.quote_id is null
      and t.coupon_discount > 0
      and exists (select 1 from public.team_quotes q
        where q.workspace_id = target_workspace and q.id = pair.quote_id and q.deleted_at is null)
    returning t.* into linked;
    if not found then continue; end if;
    total := total + 1;
    if team_private.order_is_sale(linked) then
      update public.team_quotes q set status = 'won', revision = q.revision + 1, closed_at = now(), close_reason = ''
      where q.workspace_id = target_workspace and q.id = pair.quote_id and q.status = 'sent';
    end if;
  end loop;
  return total;
end;
$$;

-- Siparişi veren kişi Kişiler'de kayıtlıysa kartını tamamlar. Kişi şöyle bulunur: sipariş bir
-- teklifle eşleşmişse teklifin kişisi; değilse aynı e-posta ya da aynı telefon.
-- Kişi bulunamayan sipariş işlenmemiş kalır; kişi sonradan eklenirse bir sonraki çalışmada işlenir.
-- İşlenen sipariş sayısını döndürür.
create function public.team_apply_order_contacts(target_workspace uuid)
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
begin
  perform team_private.require_service_role();
  for item in
    -- Kişi anahtarları bir kez hesaplanır; sipariş başına düzenli ifade çalıştırılmaz.
    with keys as materialized (
      select c.id, lower(c.email) as email, team_private.phone_key(c.phone) as phone, c.updated_at
      from public.team_contacts c where c.workspace_id = target_workspace and not c.archived
    ), pending as materialized (
      select o.*, team_private.phone_key(o.customer_phone) as phone_key
      from public.team_orders o
      where o.workspace_id = target_workspace and o.contact_applied_at is null
        and o.status not in ('deleted', 'cancelled') and o.ordered_at > now() - interval '180 days'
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
    continue when item.target_contact is null or total >= 200;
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

    insert into public.team_contact_events (workspace_id, contact_id, at, kind, note)
    select target_workspace, card.id, coalesce(item.ordered_at, now()), 'note',
      left(format('Siteden sipariş verdi (%s): %s — %s %s',
        coalesce(nullif(item.transaction_id, ''), item.remote_id::text),
        coalesce((select string_agg(i.name, ', ' order by i.line) from public.team_order_items i
          where i.workspace_id = target_workspace and i.order_id = item.remote_id and i.line <= 3), 'ürün bilgisi yok'),
        to_char(coalesce(item.final_amount, 0), 'FM999G999G990D00'), item.currency), 2000);

    update public.team_orders o set contact_id = card.id, contact_applied_at = clock_timestamp()
    where o.workspace_id = target_workspace and o.remote_id = item.remote_id;
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function public.team_coupon_quotes(uuid, jsonb), public.team_apply_coupon_matches(uuid, jsonb),
  public.team_apply_order_contacts(uuid) from public, anon, authenticated;
grant execute on function public.team_coupon_quotes(uuid, jsonb), public.team_apply_coupon_matches(uuid, jsonb),
  public.team_apply_order_contacts(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
