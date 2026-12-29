create or replace function pg_temp.act(who text, role_ text, q text) returns text language plpgsql as $$ declare v text; begin
  perform set_config('request.jwt.claims', case when who is null then '{}' else json_build_object('sub', who)::text end, true); execute 'set local role ' || role_;
  begin execute q into v; exception when others then v := 'ERR ' || sqlstate; end; reset role; return v; end $$;
do $$ declare o text := '00000000-0000-0000-0000-000000000001'; w text; v text; id1 text := gen_random_uuid(); id2 text := gen_random_uuid(); begin
  foreach w in array array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000009'] loop
    assert pg_temp.act(w, 'authenticated', 'select public.biz_load(0)') = 'ERR 42501', 'load ' || w;
    assert pg_temp.act(w, 'authenticated', format('select public.biz_save(%L, 0, ''{"x":1}'')', gen_random_uuid())) = 'ERR 42501', 'save ' || w;
  end loop; raise notice 'ok manager, staff and a second owner are refused';
  assert pg_temp.act(null, 'anon', 'select public.biz_load(0)') = 'ERR 42501'; assert pg_temp.act(null, 'service_role', 'select public.biz_load(0)') = 'ERR 42501'; assert pg_temp.act(null, 'authenticated', 'select public.biz_load(0)') = 'ERR 42501'; raise notice 'ok signed-out and server keys are refused';
  foreach w in array array['meta','parts','saves','history'] loop assert pg_temp.act(o, 'authenticated', 'select count(*) from biz.' || w) = 'ERR 42501', w; assert pg_temp.act(null, 'service_role', 'select count(*) from biz.' || w) = 'ERR 42501', w; end loop; raise notice 'ok tables cannot be read directly, even by the owner';
  v := pg_temp.act(o, 'authenticated', format('select public.biz_save(%L, 0, ''{"orders:2026-01-01":[1],"settings":{"a":1}}'')', id1)); assert v::jsonb = '{"ok":true,"rev":1}', v;
  v := pg_temp.act(o, 'authenticated', format('select public.biz_save(%L, 0, ''{"orders:2026-01-01":[1],"settings":{"a":1}}'')', id1)); assert v::jsonb = '{"ok":true,"rev":1}', v; assert (select rev from biz.meta) = 1; raise notice 'ok the same save sent twice is stored once';
  v := pg_temp.act(o, 'authenticated', format('select public.biz_save(%L, 0, ''{"settings":{"a":9}}'')', id2)); assert (v::jsonb->>'conflict')::boolean; assert (select body from biz.parts where key = 'settings') = '{"a":1}'; raise notice 'ok an out-of-date device cannot overwrite newer data';
  v := pg_temp.act(o, 'authenticated', format('select public.biz_save(%L, 1, ''{"settings":{"a":2},"orders:2026-01-01":null}'')', id2)); assert v::jsonb = '{"ok":true,"rev":2}', v;
  assert (select count(*) from biz.history) = 2 and (select before from biz.history where key = 'settings') = '{"a":1}'; v := pg_temp.act(o, 'authenticated', 'select public.biz_load(1)'); assert v::jsonb = '{"rev":2,"parts":{"settings":{"a":2},"orders:2026-01-01":null}}', v; raise notice 'ok older versions are kept; other devices get only what changed';
  assert pg_temp.act(o, 'authenticated', format('select public.biz_save(%L, 2, ''{"bad key;":1}'')', gen_random_uuid())) like 'ERR%'; assert (select rev from biz.meta) = 2; raise notice 'ok bad input is refused and nothing is half saved';
  begin delete from biz.history; raise exception 'history deleted'; exception when raise_exception then assert sqlerrm = 'The history cannot be changed.'; end; raise notice 'ok history cannot be edited or deleted';
end $$;
