-- Terk edilen kayıtlar Görevler'e iş olarak düşer: ekip arayabilsin diye telefon tutulur,
-- görev "yapıldı" denince kayıt ilgilenildi olarak işaretlenir.
-- İki işlev aynı imzayla yeniden tanımlanır; yetkileri değişmez.
begin;

alter table public.team_abandoned add column customer_phone text not null default '';

alter table public.team_today_decisions drop constraint team_today_decisions_kind_check;
alter table public.team_today_decisions add constraint team_today_decisions_kind_check
  check (kind in ('product', 'page', 'contact', 'query', 'cart'));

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
      billing_name, billing_tax_no, billing_tax_office, billing_city, source, item_count,
      ordered_at, remote_updated_at, synced_at)
    select target_workspace, r.remote_id, coalesce(r.transaction_id, ''), coalesce(r.status, ''),
      coalesce(r.payment_status, ''), coalesce(r.payment_type, ''), coalesce(r.currency, ''), r.currency_rates,
      r.amount, r.tax_amount, r.coupon_discount, r.promotion_discount, r.shipping_amount, r.general_amount, r.final_amount,
      coalesce(r.customer_name, ''), coalesce(r.customer_email, ''), coalesce(r.customer_phone, ''), r.member_id,
      coalesce(r.member_group, ''), coalesce(r.billing_name, ''), coalesce(r.billing_tax_no, ''),
      coalesce(r.billing_tax_office, ''), coalesce(r.billing_city, ''), coalesce(r.source, ''), r.item_count,
      r.ordered_at, r.remote_updated_at, clock_timestamp()
    from jsonb_to_recordset(payload) as r(
      remote_id bigint, transaction_id text, status text, payment_status text, payment_type text, currency text,
      currency_rates jsonb, amount numeric, tax_amount numeric, coupon_discount numeric, promotion_discount numeric,
      shipping_amount numeric, general_amount numeric, final_amount numeric, customer_name text, customer_email text,
      customer_phone text, member_id bigint, member_group text, billing_name text, billing_tax_no text,
      billing_tax_office text, billing_city text, source text, item_count integer,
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

create or replace function public.team_sync_today_decision(
  target_workspace uuid, operation_id uuid, target_kind text, target_reference text,
  expected_revision bigint, decision text, until_day date, analysis_marker text,
  acted_at timestamptz, record_store_change boolean, contact_revision bigint default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  action_at timestamp := acted_at at time zone 'UTC';
  fingerprint bytea;
  saved jsonb;
  canonical_url text;
  contact_id uuid;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Today write access denied' using errcode = '42501';
  end if;
  if operation_id is null or target_kind is null or target_kind not in ('product', 'page', 'contact', 'query', 'cart')
    or target_reference is null or trim(target_reference) = '' or octet_length(target_reference) > 2048
    or (expected_revision is not null and expected_revision <= 0)
    or decision is null or decision not in ('done', 'dismiss', 'snooze', 'restore')
    or (decision = 'snooze') <> (until_day is not null)
    or (until_day is not null and not isfinite(until_day))
    or (decision = 'done') <> (analysis_marker is not null)
    or length(analysis_marker) > 64
    or acted_at is null or not isfinite(acted_at) or acted_at > clock_timestamp() + interval '5 minutes'
    or record_store_change is null or (record_store_change and (decision <> 'done' or target_kind <> 'product'))
    or ((decision = 'done' and target_kind = 'contact') <> (contact_revision is not null))
    or (contact_revision is not null and contact_revision not between 1 and 2147483647)
    or (target_kind = 'contact' and target_reference !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$')
    or (target_kind = 'cart' and target_reference !~ '^(order|cart):.+$') then
    raise exception 'Invalid Today decision' using errcode = '22023';
  end if;

  fingerprint := sha256(convert_to(jsonb_build_array(target_kind, target_reference, expected_revision,
    decision, until_day, analysis_marker, action_at, record_store_change, contact_revision)::text, 'UTF8'));

  insert into team_private.today_decision_receipts (workspace_id, operation_id, actor, request_hash)
  values (target_workspace, operation_id, actor_id, fingerprint)
  on conflict on constraint today_decision_receipts_pkey do nothing;
  if not found then
    select r.result into saved from team_private.today_decision_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_today_decision.operation_id
      and r.actor = actor_id and r.request_hash = fingerprint;
    if not found then
      raise exception 'Operation identifier belongs to a different Today decision' using errcode = '22023';
    end if;
    return saved;
  end if;

  if expected_revision is null then
    insert into public.team_today_decisions as d
      (workspace_id, kind, reference, revision, action, until_day, occurred_at, analyzed_at, actor)
    values (target_workspace, target_kind, target_reference, 1, decision, until_day, action_at, analysis_marker, actor_id)
    on conflict on constraint team_today_decisions_pkey do nothing
    returning to_jsonb(d) into saved;
  else
    update public.team_today_decisions d set revision = d.revision + 1, action = decision,
      until_day = team_sync_today_decision.until_day, occurred_at = action_at, analyzed_at = analysis_marker, actor = actor_id
    where d.workspace_id = target_workspace and d.kind = target_kind and d.reference = target_reference
      and d.revision = expected_revision
    returning to_jsonb(d) into saved;
  end if;
  if not found then raise exception 'Today revision conflict' using errcode = 'PT409'; end if;

  if decision = 'done' and target_kind = 'product' then
    select nullif(trim(c.facts->>'url'), '') into canonical_url from public.team_catalog c
    where c.workspace_id = target_workspace and c.sku = target_reference and c.active for share;
    if not found then raise exception 'Catalog product is missing or inactive' using errcode = 'PT409'; end if;
    if record_store_change then
      insert into public.team_seo_work_events (workspace_id, event_key, occurred_at, sku, url, kind, reaches_store, payload)
      values (target_workspace, 'today:' || operation_id, action_at, target_reference, canonical_url, 'manual_done', true,
        jsonb_build_object('operation_id', operation_id));
    end if;
  elsif decision = 'done' and target_kind = 'contact' then
    contact_id := target_reference::uuid;
    update public.team_contacts c set revision = c.revision + 1,
      last_contact_at = greatest(c.last_contact_at, acted_at), next_step_at = null, next_step_note = ''
    where c.workspace_id = target_workspace and c.id = contact_id
      and c.revision = contact_revision and not c.archived;
    if not found then raise exception 'Contact revision conflict' using errcode = 'PT409'; end if;
    insert into public.team_contact_events (workspace_id, contact_id, at, kind)
    values (target_workspace, contact_id, acted_at, 'followup_done');
  elsif decision = 'done' and target_kind = 'cart' then
    -- Terk edilen kayıtla ilgilenildi: bir daha Görevler'e düşmez.
    update public.team_abandoned a set handled_at = acted_at, handled_by = actor_id
    where a.workspace_id = target_workspace
      and a.kind = split_part(target_reference, ':', 1)
      and a.session_id = substr(target_reference, strpos(target_reference, ':') + 1);
    if not found then raise exception 'Abandoned record is missing' using errcode = 'PT409'; end if;
  end if;

  update team_private.today_decision_receipts r set result = saved
  where r.workspace_id = target_workspace and r.operation_id = team_sync_today_decision.operation_id;
  return saved;
end;
$$;

notify pgrst, 'reload schema';
commit;
