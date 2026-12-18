-- Sürüm çakışmaları SQLSTATE 40001 ile bildiriliyordu. 40001 "serialization failure" demektir ve
-- PostgREST bu kodu gören işlemi kendiliğinden, durmadan yeniden dener. Eski sürümle yapılan tek
-- bir çağrı (ör. teklif durumu değiştirme) sunucuda saniyede binlerce denemelik bir döngüye
-- dönüşüp işlemciyi dolduruyordu (18 Aralık 2026: 456 milyon geri alınmış işlem).
-- Çakışma kalıcı bir uygulama hatasıdır: PT409 → HTTP 409, yeniden deneme yok.
-- 20261119000900 bunu iki eşitleme işlevi için yapmıştı; burada 40001 kullanan bütün işlevler
-- gövdeleri yeniden yazılmadan, mevcut tanımları üzerinden düzeltilir (yetkiler korunur).
do $$
declare
  target record;
  definition text;
begin
  for target in
    select p.oid, n.nspname, p.proname
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'team_private') and p.prokind = 'f' and p.prosrc like '%40001%'
  loop
    definition := pg_catalog.pg_get_functiondef(target.oid);
    definition := regexp_replace(definition, 'errcode\s*=\s*''40001''', 'errcode = ''PT409''', 'g');
    if definition like '%40001%' then
      raise exception 'Unexpected 40001 usage in %.%', target.nspname, target.proname;
    end if;
    execute definition;
  end loop;
end
$$;

notify pgrst, 'reload schema';
