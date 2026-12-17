begin;

create function team_private.record_team_quote_sent_contact()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  sent_time timestamptz := coalesce(new.sent_at, now());
begin
  update public.team_contacts c set
    last_contact_at = greatest(c.last_contact_at, sent_time),
    revision = c.revision + 1
  where c.workspace_id = new.workspace_id and c.id = new.contact_id;

  insert into public.team_contact_events (workspace_id, contact_id, at, kind, note)
  values (new.workspace_id, new.contact_id, sent_time, 'quote_sent', format('%s gönderildi', new.no));

  insert into public.team_contact_products (workspace_id, contact_id, sku, at)
  select distinct new.workspace_id, new.contact_id, btrim(line.sku), sent_time
  from public.team_quote_items line
  where line.workspace_id = new.workspace_id and line.quote_id = new.id
    and nullif(btrim(line.sku), '') is not null
  on conflict (workspace_id, contact_id, sku) do nothing;

  return null;
end;
$$;

revoke all on function team_private.record_team_quote_sent_contact() from public, anon, authenticated, service_role;

create trigger team_quotes_sent_contact_activity
after update of status on public.team_quotes
for each row when (old.status is distinct from new.status and new.status = 'sent' and new.contact_id is not null)
execute function team_private.record_team_quote_sent_contact();

commit;
