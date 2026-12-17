begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000091'),
  ('00000000-0000-0000-0000-000000000092');
insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000091', 'IdeaSoft page fixture');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000091', '00000000-0000-0000-0000-000000000091', 'editor'),
  ('10000000-0000-0000-0000-000000000091', '00000000-0000-0000-0000-000000000092', 'viewer');
insert into public.team_gsc_snapshots (workspace_id, window_start, window_end, captured_at, source, row_count, clicks, impressions)
values ('10000000-0000-0000-0000-000000000091', current_date - 28, current_date, now(), 'fixture', 1, 0, 1);
insert into public.team_gsc_page_rows (workspace_id, window_start, window_end, url, clicks, impressions, position)
values ('10000000-0000-0000-0000-000000000091', current_date - 28, current_date, 'https://shop.example.com/kategori/a', 0, 1, 5);

do $$
begin
  if has_function_privilege('authenticated', 'public.team_confirm_ideasoft_page(uuid,uuid,text,bigint,jsonb,timestamptz,boolean)', 'execute')
      or has_function_privilege('authenticated', 'public.team_claim_ideasoft_page_create(uuid,uuid,text,text,uuid,boolean)', 'execute') then
    raise exception 'Desktop may use server-only IdeaSoft RPC';
  end if;
end $$;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000091';
  editor uuid := '00000000-0000-0000-0000-000000000091';
  viewer uuid := '00000000-0000-0000-0000-000000000092';
  operation uuid := '20000000-0000-0000-0000-000000000091';
  another uuid := '20000000-0000-0000-0000-000000000092';
  at timestamptz := now() - interval '2 minutes';
  active jsonb := '{"name":"A","slug":"a","status":1,"page_title":"Merchants confirmed"}';
begin
  if not public.team_claim_ideasoft_page_create(ws, editor, 'category', 'slug:a', operation, false)
    or public.team_claim_ideasoft_page_create(ws, editor, 'category', 'slug:a', another, false)
    or public.team_claim_ideasoft_page_create(ws, editor, 'category', 'slug:a', another, true)
    or not public.team_claim_ideasoft_page_create(ws, editor, 'category', 'slug:a', operation, true) then
    raise exception 'Concurrent creations were not serialized';
  end if;
  begin
    perform public.team_confirm_ideasoft_page(ws, viewer, 'category', 7, active, at, true);
    raise exception 'Viewer confirmed a page';
  exception when insufficient_privilege then null;
  end;
  perform public.team_confirm_ideasoft_page(ws, editor, 'category', 7, active, at, true);
  perform public.team_confirm_ideasoft_page(ws, editor, 'category', 7, active, at, true);
  perform public.team_confirm_ideasoft_page(ws, editor, 'category', 7, active || '{"page_title":"Older response"}', at - interval '1 second', false);
  perform public.team_confirm_ideasoft_page(ws, editor, 'brand', 7, '{"name":"B","slug":"b","status":0}', at, true);
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000091', true);
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000091';
  merchant_at timestamptz := now() - interval '2 minutes';
  preview jsonb := '[{"kind":"category","remote_id":7,"facts":{"name":"A","slug":"a","status":0,"page_title":"Old inventory"}}]';
begin
  perform public.team_patch_store_page_draft(ws, 'category', 7, '30000000-0000-0000-0000-000000000091', 1,
    '{"draft_page_title":"Keep latest draft"}');
  perform public.team_record_store_inventory(ws, preview);
  perform public.team_record_store_inventory_observed(ws, preview, merchant_at - interval '1 minute');
  if not exists (select 1 from public.team_store_pages where workspace_id=ws and kind='category' and remote_id=7
    and details->>'page_title'='Merchants confirmed' and details->>'draft_page_title'='Keep latest draft'
    and details->>'status'='1' and details->>'pushed_at'<>'' and revision=2) then
    raise exception 'Older observations overwrote confirmed merchant facts or draft';
  end if;
  perform public.team_record_store_inventory_observed(ws, preview, public.team_begin_store_inventory(ws));
  if not exists (select 1 from public.team_store_pages where workspace_id=ws and kind='category' and remote_id=7
    and details->>'page_title'='Old inventory' and details->>'draft_page_title'='Keep latest draft'
    and details->>'pushed_at'<>'' and revision=2) then
    raise exception 'A newer inventory did not refresh facts with draft and history intact';
  end if;
  if (select count(*) from public.team_seo_work_events where workspace_id=ws and kind='store_page_push') <> 1
      or not exists (select 1 from public.team_seo_work_events where workspace_id=ws and kind='store_page_push'
        and url='https://shop.example.com/kategori/a' and sku is null and reaches_store) then
    raise exception 'A verified live-page event was missing, repeated, or measured against the wrong page';
  end if;
end $$;
reset role;
rollback;
