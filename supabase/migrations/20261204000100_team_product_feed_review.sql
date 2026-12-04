-- Record a feed review through the existing revisioned product SEO queue.
-- Product meta, description and technical snapshots share the scoped revision and idempotency checks.
-- CREATE OR REPLACE retains the function's current grants.
create or replace function public.team_sync_product_seo(
  target_workspace uuid, operation_id uuid, target_sku text, expected_revision integer, changes jsonb
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  next_revision integer := coalesce(expected_revision, 0) + 1;
  fingerprint text := sha256(convert_to(jsonb_build_array(target_sku, expected_revision, changes)::text, 'UTF8'))::text;
begin
  if not team_private.can_access(target_workspace, true) then
    raise exception 'Product SEO write access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' or changes = '{}'::jsonb
    or (expected_revision is not null and expected_revision < 1)
    or (changes ? 'reviewed_fp') is distinct from (changes ? 'reviewed_facts_json') then
    raise exception 'Invalid product SEO changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(changes) as item(key, value) where
    case
      when key in ('target_keyword', 'draft_title', 'draft_descriptions', 'draft_keywords',
        'draft_search_keywords', 'draft_details', 'tech_source_text', 'tech_table_source_text')
      then jsonb_typeof(value) not in ('string', 'null')
      when key = 'reviewed_fp' then jsonb_typeof(value) is distinct from 'string'
        or (value #>> '{}') !~ '^[0-9a-f]{16}$'
      when key = 'reviewed_facts_json' then
        case
          when jsonb_typeof(value) is distinct from 'object' then true
          when (select count(*) from jsonb_object_keys(value)) <> 6 then true
          when jsonb_typeof(value -> 'images') is distinct from 'array' then true
          else exists (
            select 1 from unnest(array['name','brand','main_category','category','details']) field(name)
            where jsonb_typeof(value -> field.name) is distinct from 'string'
          ) or btrim(value ->> 'name') = ''
            or jsonb_array_length(value -> 'images') > 4 or exists (
              select 1 from jsonb_array_elements(value -> 'images') image(url)
              where jsonb_typeof(image.url) is distinct from 'string' or btrim(image.url #>> '{}') = ''
            )
        end
      when key in ('meta_status', 'details_status', 'tech_status')
      then value not in ('"pending"'::jsonb, '"done"'::jsonb)
      when key = 'tech_specs_json' then jsonb_typeof(value) not in ('array', 'null')
      when key in ('tech_model', 'meta_model', 'details_model') then jsonb_typeof(value) not in ('string', 'null')
        or char_length(value #>> '{}') > 128
      when key = 'tech_history_json' then
        case jsonb_typeof(value)
          when 'null' then false
          when 'array' then jsonb_array_length(value) > 5 or exists (
            select 1 from jsonb_array_elements(value) as history(snapshot)
            where jsonb_typeof(snapshot) is distinct from 'object'
              or jsonb_typeof(snapshot -> 'at') is distinct from 'string'
              or jsonb_typeof(snapshot -> 'groups') is distinct from 'array'
              or (snapshot ? 'source' and jsonb_typeof(snapshot -> 'source') <> 'string')
              or (snapshot ? 'model' and (jsonb_typeof(snapshot -> 'model') not in ('string', 'null')
                or char_length(snapshot ->> 'model') > 128))
          )
          else true
        end
      when key in ('meta_history_json', 'details_history_json') then
        case jsonb_typeof(value)
          when 'null' then false
          when 'array' then jsonb_array_length(value) > 5 or exists (
            select 1 from jsonb_array_elements(value) as history(snapshot)
            where jsonb_typeof(snapshot) is distinct from 'object'
              or jsonb_typeof(snapshot -> 'at') is distinct from 'string'
              or (snapshot ? 'model' and (jsonb_typeof(snapshot -> 'model') not in ('string', 'null')
                or char_length(snapshot ->> 'model') > 128))
              or case when key = 'meta_history_json' then exists (
                  select 1 from unnest(array['title','descriptions','keywords','search_keywords','target_keyword']) f(name)
                  where jsonb_typeof(snapshot -> f.name) is distinct from 'string'
                )
                else jsonb_typeof(snapshot -> 'html') is distinct from 'string'
              end
          )
          else true
        end
      else true
    end
  ) then
    raise exception 'Invalid SEO field' using errcode = '22023';
  end if;

  insert into team_private.product_seo_sync_receipts as receipt
    (workspace_id, operation_id, actor, request_hash, revision)
  values (target_workspace, operation_id, auth.uid(), fingerprint, next_revision)
  on conflict on constraint product_seo_sync_receipts_pkey do nothing;
  if not found then
    select r.revision into next_revision from team_private.product_seo_sync_receipts r
    where r.workspace_id = target_workspace and r.operation_id = team_sync_product_seo.operation_id
      and r.actor = auth.uid() and r.request_hash = fingerprint;
    if not found then
      raise exception 'Operation identifier belongs to a different request' using errcode = '22023';
    end if;
    return next_revision;
  end if;

  perform 1 from public.team_catalog c where c.workspace_id = target_workspace
    and c.sku = target_sku and c.active for update;
  if not found then
    raise exception 'Catalog product is missing or inactive' using errcode = '22023';
  end if;
  if expected_revision is null then
    insert into public.team_product_seo (workspace_id, sku, draft)
    values (target_workspace, target_sku, changes)
    on conflict (workspace_id, sku) do nothing;
  else
    update public.team_product_seo seo set draft = seo.draft || changes,
      revision = next_revision, updated_at = now()
    where seo.workspace_id = target_workspace and seo.sku = target_sku and seo.revision = expected_revision;
  end if;
  if not found then
    raise exception 'Product SEO revision conflict' using errcode = 'PT409';
  end if;
  return next_revision;
end;
$$;
