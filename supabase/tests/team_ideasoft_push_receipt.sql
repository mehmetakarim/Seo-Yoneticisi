begin;

insert into public.workspaces (id, name) values
  ('10000000-0000-0000-0000-000000000071', 'IdeaSoft receipt fixture'),
  ('10000000-0000-0000-0000-000000000072', 'Other IdeaSoft receipt fixture');
insert into public.team_catalog (workspace_id, sku, name, facts) values
  ('10000000-0000-0000-0000-000000000071', 'SKU-1', 'Product', '{"url":"https://merchant.example.com/urun/product"}'),
  ('10000000-0000-0000-0000-000000000072', 'SKU-1', 'Other product', '{"url":"https://other.example.com/urun/product"}');

do $$
begin
  if has_function_privilege('authenticated', 'public.team_record_ideasoft_push(uuid,text,text,timestamptz,bigint)', 'EXECUTE')
    or has_function_privilege('anon', 'public.team_record_ideasoft_push(uuid,text,text,timestamptz,bigint)', 'EXECUTE') then
    raise exception 'Desktop role can record a merchant event';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  ws uuid := '10000000-0000-0000-0000-000000000071';
  other_ws uuid := '10000000-0000-0000-0000-000000000072';
  preview_key text := 'ideasoft:' || repeat('a', 64);
  first_at timestamptz := date_trunc('milliseconds', now());
  first_result jsonb;
begin
  if public.team_record_ideasoft_push(ws, 'SKU-1', preview_key) is not null then
    raise exception 'An unknown receipt returned a publication';
  end if;
  first_result := public.team_record_ideasoft_push(ws, 'SKU-1', preview_key, first_at, 7);
  if first_result->'id' is distinct from '7'::jsonb
    or first_result->>'pushed_at' is distinct from to_char(first_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') then
    raise exception 'Wrong publication receipt: %', first_result;
  end if;
  if public.team_record_ideasoft_push(ws, 'SKU-1', preview_key, first_at + interval '1 second', 7) is distinct from first_result
    or public.team_record_ideasoft_push(ws, 'SKU-1', preview_key) is distinct from first_result then
    raise exception 'Replay changed the publication receipt';
  end if;
  if public.team_record_ideasoft_push(other_ws, 'SKU-1', preview_key) is not null
    or public.team_record_ideasoft_push(ws, 'SKU-1', preview_key, first_at, 8) is not null then
    raise exception 'A receipt resolved across workspace or product';
  end if;
  begin
    perform public.team_record_ideasoft_push(ws, 'ABSENT', preview_key, first_at, 7);
    raise exception 'An absent catalog SKU recorded a publication';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.team_seo_work_events
      where workspace_id = '10000000-0000-0000-0000-000000000071') <> 1 or not exists (
    select 1 from public.team_seo_work_events
    where workspace_id = '10000000-0000-0000-0000-000000000071' and kind = 'ideasoft_push' and reaches_store
      and sku = 'SKU-1' and url = 'https://merchant.example.com/urun/product'
  ) then
    raise exception 'Expected one measured event with the workspace catalog URL';
  end if;
end;
$$;

rollback;
