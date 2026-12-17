begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a2');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-0000000000a1', 'Store publication fixture'),
  ('10000000-0000-0000-0000-0000000000a2', 'Unrelated store fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'editor'),
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'viewer');

do $$
begin
  if has_function_privilege('authenticated', 'public.team_confirm_ideasoft_page_publication(uuid,uuid,text,bigint,jsonb,timestamptz,boolean)', 'execute')
    or has_function_privilege('anon', 'public.team_gsc_outcome_inputs(uuid)', 'execute') then
    raise exception 'Store publication or GSC outcome access was widened';
  end if;
end $$;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  editor uuid := '00000000-0000-0000-0000-0000000000a1';
  viewer uuid := '00000000-0000-0000-0000-0000000000a2';
  at timestamptz := now() - interval '2 days';
  passive jsonb := '{"name":"Fixture","slug":"new-page","status":0}';
  active jsonb := passive || '{"status":1}';
begin
  perform public.team_confirm_ideasoft_page(ws, editor, 'brand', 12, passive, at - interval '1 hour', true);
  begin
    perform public.team_confirm_ideasoft_page_publication(ws, viewer, 'brand', 12, active, at, false);
    raise exception 'Viewer recorded a publication';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_confirm_ideasoft_page_publication(ws, editor, 'brand', 12, passive, at, false);
    raise exception 'A passive page was published';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.team_confirm_ideasoft_page_publication(ws, editor, 'brand', 12, active, at, true);
    raise exception 'Publication was combined with a separate SEO push';
  exception when invalid_parameter_value then null;
  end;
  perform public.team_confirm_ideasoft_page_publication(ws, editor, 'brand', 12, active, at, false);
  perform public.team_confirm_ideasoft_page_publication(ws, editor, 'brand', 12, active, at + interval '1 second', false);
end $$;
reset role;

do $$
declare
  ws uuid := '10000000-0000-0000-0000-0000000000a1';
  at timestamptz := now() - interval '2 days';
begin
  if (select count(*) from public.team_seo_work_events where workspace_id=ws and kind='store_page_publish') <> 1
    or not exists (select 1 from public.team_seo_work_events where workspace_id=ws
      and kind='store_page_publish' and occurred_at=at at time zone 'UTC' and url is null and sku is null and reaches_store) then
    raise exception 'Publication was repeated, timestamp changed, or URL guessed';
  end if;
  if not exists (select 1 from public.team_store_pages where workspace_id=ws and remote_id=12 and kind='brand'
    and revision=1 and details->>'status'='1'
    and (details->>'pushed_at')::timestamptz=date_trunc('milliseconds', at - interval '1 hour')
    and (details->>'published_at')::timestamptz=date_trunc('milliseconds', at)) then
    raise exception 'Publication did not preserve SEO metadata or the original timestamp';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
do $$
declare
  inputs jsonb := public.team_gsc_outcome_inputs('10000000-0000-0000-0000-0000000000a1');
begin
  if inputs->'events'->0->>'kind' is distinct from 'store_page_publish'
    or inputs->'events'->0->'url' is distinct from 'null'::jsonb
    or inputs->'page_rows' is distinct from '[]'::jsonb
    or public.team_gsc_outcome_inputs('10000000-0000-0000-0000-0000000000a2') is not null then
    raise exception 'Unmeasured publication exposed a guessed URL or unrelated workspace';
  end if;
end $$;
reset role;

insert into public.team_gsc_snapshots (workspace_id, window_start, window_end, captured_at, source, row_count, clicks, impressions)
values ('10000000-0000-0000-0000-0000000000a1', current_date-28, current_date, now(), 'fixture', 2, 2, 8),
       ('10000000-0000-0000-0000-0000000000a2', current_date-28, current_date, now(), 'fixture', 1, 1, 4),
       ('10000000-0000-0000-0000-0000000000a1', current_date-36, current_date-8, now(), 'fixture', 1, 1, 4);
insert into public.team_gsc_page_rows (workspace_id, window_start, window_end, url, clicks, impressions, position)
values ('10000000-0000-0000-0000-0000000000a1', current_date-28, current_date, 'https://shop.example.com/marka/new-page', 1, 4, 5),
       ('10000000-0000-0000-0000-0000000000a1', current_date-28, current_date, 'https://shop.example.com/kategori/new-page', 1, 4, 5),
       ('10000000-0000-0000-0000-0000000000a2', current_date-28, current_date, 'https://other.example.com/marka/new-page', 1, 4, 5),
       ('10000000-0000-0000-0000-0000000000a1', current_date-36, current_date-8, 'https://old.example.com/marka/new-page', 1, 4, 5);

set local role authenticated;
do $$
declare
  inputs jsonb := public.team_gsc_outcome_inputs('10000000-0000-0000-0000-0000000000a1');
begin
  if inputs->'events'->0->>'url' is distinct from 'https://shop.example.com/marka/new-page'
    or jsonb_array_length(inputs->'page_rows') is distinct from 1
    or inputs->'page_rows'->0->>'url' is distinct from 'https://shop.example.com/marka/new-page' then
    raise exception 'Publication did not pick up the exact later GSC URL';
  end if;
end $$;
reset role;

insert into public.team_gsc_page_rows (workspace_id, window_start, window_end, url, clicks, impressions, position)
values ('10000000-0000-0000-0000-0000000000a1', current_date-28, current_date, 'https://second.example.com/marka/new-page', 1, 4, 5);
set local role authenticated;
do $$
declare
  inputs jsonb := public.team_gsc_outcome_inputs('10000000-0000-0000-0000-0000000000a1');
begin
  if inputs->'events'->0->'url' is distinct from 'null'::jsonb or inputs->'page_rows' is distinct from '[]'::jsonb then
    raise exception 'Competing GSC URLs were silently attributed';
  end if;
end $$;
reset role;
rollback;
