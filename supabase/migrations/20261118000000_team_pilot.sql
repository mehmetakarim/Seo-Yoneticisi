create schema if not exists team_private;
revoke all on schema team_private from public;
grant usage on schema team_private to authenticated;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0)
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  primary key (workspace_id, user_id)
);

create function team_private.can_access(target uuid, needs_write boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members
    where workspace_id = target and user_id = (select auth.uid())
      and (not needs_write or role in ('owner', 'editor'))
  );
$$;
revoke all on function team_private.can_access(uuid, boolean) from public;
grant execute on function team_private.can_access(uuid, boolean) to authenticated;

create table public.team_contacts (
  workspace_id uuid not null references public.workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  company text not null default '',
  email text not null default '',
  phone text not null default '',
  channel text not null default '',
  note text not null default '',
  last_contact_at timestamptz,
  next_step_at date,
  next_step_note text not null default '',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0),
  primary key (workspace_id, id)
);
create index team_contacts_next_step on public.team_contacts(workspace_id, next_step_at);

create table public.team_contact_events (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  contact_id uuid not null,
  at timestamptz not null,
  kind text not null,
  note text not null default '',
  primary key (workspace_id, id),
  foreign key (workspace_id, contact_id) references public.team_contacts(workspace_id, id)
);
create index team_contact_events_contact on public.team_contact_events(workspace_id, contact_id, at);

create table public.team_contact_tags (
  workspace_id uuid not null,
  contact_id uuid not null,
  tag text not null,
  primary key (workspace_id, contact_id, tag),
  foreign key (workspace_id, contact_id) references public.team_contacts(workspace_id, id)
);

create table public.team_contact_products (
  workspace_id uuid not null,
  contact_id uuid not null,
  sku text not null,
  at timestamptz not null,
  primary key (workspace_id, contact_id, sku),
  foreign key (workspace_id, contact_id) references public.team_contacts(workspace_id, id)
);

create table public.team_quotes (
  workspace_id uuid not null references public.workspaces(id),
  id uuid not null default gen_random_uuid(),
  no text not null check (length(trim(no)) > 0),
  contact_id uuid,
  status text not null default 'draft' check (status in ('draft', 'sent', 'won', 'lost', 'expired')),
  currency text not null default 'USD' check (currency in ('USD', 'TRY')),
  fx_rate numeric,
  fx_date date,
  valid_until date,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  closed_at timestamptz,
  close_reason text not null default '',
  revision integer not null default 1 check (revision > 0),
  primary key (workspace_id, id),
  unique (workspace_id, no),
  foreign key (workspace_id, contact_id) references public.team_contacts(workspace_id, id)
);
create index team_quotes_contact on public.team_quotes(workspace_id, contact_id);

create table public.team_quote_items (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  quote_id uuid not null,
  sku text,
  name text not null,
  qty numeric not null default 1,
  unit_price numeric not null default 0,
  tax_rate numeric not null default 0,
  cost numeric,
  sort integer not null default 0,
  primary key (workspace_id, id),
  foreign key (workspace_id, quote_id) references public.team_quotes(workspace_id, id)
);
create index team_quote_items_quote on public.team_quote_items(workspace_id, quote_id, sort);

create table public.team_quote_versions (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  quote_id uuid not null,
  version integer not null,
  snapshot_json jsonb not null,
  at timestamptz not null,
  primary key (workspace_id, id),
  unique (workspace_id, quote_id, version),
  foreign key (workspace_id, quote_id) references public.team_quotes(workspace_id, id)
);

create function team_private.require_next_revision()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.revision <> old.revision + 1 then
    raise exception 'Revision conflict: reload the record.' using errcode = '40001';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger team_contacts_revision before update on public.team_contacts
for each row execute function team_private.require_next_revision();
create trigger team_quotes_revision before update on public.team_quotes
for each row execute function team_private.require_next_revision();

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
revoke all on public.workspaces, public.workspace_members from anon, authenticated;
grant select on public.workspaces, public.workspace_members to authenticated;
create policy workspace_read on public.workspaces for select to authenticated
  using (team_private.can_access(id, false));
create policy membership_read on public.workspace_members for select to authenticated
  using (team_private.can_access(workspace_id, false));

do $$
declare
  relation text;
begin
  foreach relation in array array[
    'team_contacts', 'team_contact_events', 'team_contact_tags', 'team_contact_products',
    'team_quotes', 'team_quote_items', 'team_quote_versions'
  ] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from anon, authenticated', relation);
    execute format('grant select on public.%I to authenticated', relation);
    execute format(
      'create policy read_team_records on public.%I for select to authenticated
       using (team_private.can_access(workspace_id, false))', relation
    );
  end loop;
end;
$$;

grant insert on public.team_contacts, public.team_quotes to authenticated;
grant update (name, company, email, phone, channel, note, last_contact_at, next_step_at,
              next_step_note, archived, revision) on public.team_contacts to authenticated;
grant update (no, contact_id, currency, fx_rate, fx_date, valid_until, note, revision)
  on public.team_quotes to authenticated;
create policy insert_contact on public.team_contacts for insert to authenticated
  with check (team_private.can_access(workspace_id, true));
create policy update_contact on public.team_contacts for update to authenticated
  using (team_private.can_access(workspace_id, true))
  with check (team_private.can_access(workspace_id, true));
create policy insert_draft_quote on public.team_quotes for insert to authenticated
  with check (status = 'draft' and sent_at is null and closed_at is null
              and team_private.can_access(workspace_id, true));
create policy update_draft_quote on public.team_quotes for update to authenticated
  using (status = 'draft' and team_private.can_access(workspace_id, true))
  with check (status = 'draft' and team_private.can_access(workspace_id, true));

alter publication supabase_realtime add table public.team_contacts, public.team_quotes;
