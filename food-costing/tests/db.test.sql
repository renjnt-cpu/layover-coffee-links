-- Calculation tests (as the owner), then attack tests (as everyone else). Any failure stops the script.
\set ON_ERROR_STOP on
create function public.t(label text, got anyelement, want anyelement) returns void language plpgsql as $$ begin
  if got is distinct from want then raise exception 'FAIL %: got %, wanted %', label, got, want; end if; raise notice 'ok  %', label; end $$;
create function public.tf(label text, sql text, pat text) returns void language plpgsql as $$ declare m text; begin
  begin execute sql; exception when others then get stacked diagnostics m = message_text; if m !~* pat then raise exception 'FAIL %: wrong error: %', label, m; end if; raise notice 'ok  %  [%]', label, m; return; end;
  raise exception 'FAIL %: it was allowed', label; end $$;
grant execute on function public.t(text,anyelement,anyelement), public.tf(text,text,text) to anon, service_role;
grant create on schema public to authenticated; grant temp on database costing_test to authenticated;
create table public.k (k text primary key, v uuid); grant all on public.k to authenticated, anon, service_role;
set role authenticated; set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001"}';
\set D '''00000000-0000-0000-0000-0000000000d1'''
\set P '''00000000-0000-0000-0000-0000000000b2'''
select t('owner may enter', cost_access(), true);
select t('menu brought in', cost_sync_menu(), 4);
-- The brief's example: beef 550/kg, 100 g = 55.00 before wastage
insert into k select 'beef', (cost_ingredient_save('{"name":"Ground beef","category":"Meat","supplier":"Market","purchase_price":550,"purchase_qty":1,"purchase_unit":"kg"}')->>'id')::uuid;
insert into k select 'patty', (cost_item_save(jsonb_build_object('kind','sub','name','Burger patty','yield_qty',1,'yield_unit','pcs','lines',jsonb_build_array(jsonb_build_object('ingredient_id',(select v from k where k='beef'),'qty',100,'unit','g'))))->>'id')::uuid;
insert into k select 'box', (cost_ingredient_save('{"kind":"packaging","name":"Burger box","purchase_price":250,"purchase_qty":1,"purchase_unit":"packs","pack_size":50,"pack_unit":"pcs"}')->>'id')::uuid;
insert into k select 'burger', (i->>'id')::uuid from jsonb_array_elements(cost_load()->'items') i where i->>'name'='Classic Burger';
create function public.bjson() returns jsonb language sql as $$ select cost_item_get((select v from k where k='burger')) $$;
select t('patty costs 55.00', round((select (c->>'cost')::numeric from jsonb_array_elements(cost_load()->'subs') c limit 1),4), 55.0000);
select cost_item_save(bjson() || jsonb_build_object('direct_labor',5,'overhead',4,'lines',jsonb_build_array(jsonb_build_object('sub_id',(select v from k where k='patty'),'qty',1,'unit','pcs'),jsonb_build_object('ingredient_id',(select v from k where k='box'),'qty',1,'unit','pcs')))) is not null;
create function public.e(b uuid, ch text, f text) returns numeric language sql as $$ select round((x->>f)::numeric,4) from jsonb_array_elements(cost_channels(b)) x, jsonb_array_elements(cost_load()->'channels') c where c->>'code'=ch and x->>'channel_id'=c->>'id' and x->>'item_id'=(select v::text from k where k='burger') $$;
select t('ingredient cost', e(:D,'walk_in','ingredient_cost'), 55.0000);
select t('packaging from a pack of 50', e(:D,'walk_in','packaging_cost'), 5.0000);
select t('production = 55+5+5+4', e(:D,'walk_in','production_cost'), 69.0000);
select t('gross profit = 89-65', e(:D,'walk_in','gross_profit'), 24.0000);
select t('food cost % = 55/89', e(:D,'walk_in','food_pct'), round(5500/89.0,4));
select t('suggested = 55/0.35', e(:D,'walk_in','suggested_price'), round(55/0.35,4));
select t('Grab fee 40% of 89', e(:D,'grabfood','commission'), 35.6000);
select t('Grab net revenue', e(:D,'grabfood','net_revenue'), 53.4000);
select t('Grab contribution = 89-35.6-65', e(:D,'grabfood','contribution'), -11.6000);
select t('Foodpanda same 40%', e(:D,'foodpanda','contribution'), -11.6000);
-- yield and wastage counted once: 550 / (1000 x 0.9 x 0.95)
create function public.beef() returns jsonb language sql as $$ select i from jsonb_array_elements(cost_load()->'ingredients') i where i->>'name'='Ground beef' $$;
select t('preview shows impact', (select jsonb_array_length(cost_ingredient_save(beef() || '{"purchase_price":660}', true)->'impact')), 2);
select t('preview saved nothing', (beef()->>'purchase_price')::numeric, 550::numeric);
select t('preview wrote no history', jsonb_array_length(cost_price_history((select v from k where k='beef'))), 1);
select cost_ingredient_save(beef() || '{"yield_pct":90,"wastage_pct":5}') is not null;
select t('yield and wastage once', e(:D,'walk_in','ingredient_cost'), round(100*550/855.0,4));
select cost_ingredient_save(beef() || '{"yield_pct":100,"wastage_pct":0,"purchase_price":660}') is not null;
select t('price change flows through sub-recipe', e(:D,'walk_in','ingredient_cost'), 66.0000);
select t('previous price kept', (beef()->>'previous_price')::numeric, 550::numeric);
select t('increase is 20%', round((select (h->>'pct')::numeric from jsonb_array_elements(cost_price_history((select v from k where k='beef'))) h limit 1),4), 20.0000);
select cost_ingredient_save(beef() || jsonb_build_object('purchase_price',1320,'purchase_qty',2)) is not null;
select t('bigger pack is not an increase', round((select (h->>'pct')::numeric from jsonb_array_elements(cost_price_history((select v from k where k='beef'))) h limit 1),4), 0.0000);
-- branch differences
select cost_ingredient_save(beef() || jsonb_build_object('branches',jsonb_build_array(jsonb_build_object('branch_id',:P,'purchase_price',1000)))) is not null;
select t('Pelaez has its own beef cost', e(:P,'walk_in','ingredient_cost'), 50.0000);
select t('Hernan Cortes unchanged', e(:D,'walk_in','ingredient_cost'), 66.0000);
select cost_item_save(bjson() || jsonb_build_object('branches',jsonb_build_array(jsonb_build_object('branch_id',:P,'selling_price',99,'overhead',6,'packaging_extra',1)))) is not null;
select t('Pelaez own price', e(:P,'walk_in','price'), 99.0000); select t('Pelaez own overhead+packaging', e(:P,'walk_in','production_cost'), 67.0000); select t('Hernan Cortes price from menu', e(:D,'walk_in','price'), 89.0000);
-- liters to grams with density
insert into k select 'milk', (cost_ingredient_save('{"name":"UHT milk","purchase_price":100,"purchase_qty":1,"purchase_unit":"L"}')->>'id')::uuid;
select tf('liters vs grams refused without density', $$select cost_item_save(jsonb_build_object('name','X','lines',jsonb_build_array(jsonb_build_object('ingredient_id',(select v from k where k='milk'),'qty',150,'unit','g'))))$$, 'cannot be measured');
select cost_ingredient_save(jsonb_build_object('id',(select v from k where k='milk'),'name','UHT milk','purchase_price',100,'purchase_unit','L','g_per_ml',1.03)) is not null;
select t('150 g of milk', round((cost_item_save(jsonb_build_object('name','X','lines',jsonb_build_array(jsonb_build_object('ingredient_id',(select v from k where k='milk'),'qty',150,'unit','g'))),true)->'costs'->0->>'ingredient_cost')::numeric,4), round(15/1.03,4));
select t('batch divided by yield', round((cost_item_save(jsonb_build_object('name','X','yield_qty',10,'lines',jsonb_build_array(jsonb_build_object('ingredient_id',(select v from k where k='milk'),'qty',1,'unit','L'),jsonb_build_object('ingredient_id',(select v from k where k='box'),'qty',1,'unit','pcs'))),true)->'costs'->0->>'ingredient_cost')::numeric,4), 10.0000);
-- guards on bad data
select tf('loop refused', $$with a as (select (cost_item_save(jsonb_build_object('kind','sub','name','S1','yield_unit','g','lines',jsonb_build_array(jsonb_build_object('sub_id',(select v from k where k='patty'),'qty',1,'unit','pcs'))))->>'id')::uuid id) select cost_item_save(cost_item_get((select v from k where k='patty')) || jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('sub_id',(select id from a),'qty',1,'unit','g'))))$$, 'loop');
select tf('negative price', $$select cost_ingredient_save('{"name":"N","purchase_price":-1,"purchase_unit":"g"}')$$, 'must be from'); select tf('zero yield', $$select cost_ingredient_save('{"name":"N","purchase_unit":"g","yield_pct":0}')$$, 'must be from'); select tf('text price', $$select cost_ingredient_save('{"name":"N","purchase_price":"abc","purchase_unit":"g"}')$$, 'must be a number');
select tf('duplicate name', $$select cost_ingredient_save('{"name":" ground BEEF ","purchase_unit":"g"}')$$, 'already exists'); select tf('archive in use', $$select cost_ingredient_archive((select v from k where k='box'), true)$$, 'Still used');
select tf('packaging in a sub-recipe', $$select cost_item_save(jsonb_build_object('kind','sub','name','S2','yield_unit','g','lines',jsonb_build_array(jsonb_build_object('ingredient_id',(select v from k where k='box'),'qty',1,'unit','pcs'))))$$, 'not counted twice');
-- promo: buy 1 get 1 burger on Grab. list 178, pays 89, fee 35.6, cost 2 x 76
create function public.ch(c text) returns text language sql as $$ select x->>'id' from jsonb_array_elements(cost_load()->'channels') x where x->>'code'=c $$;
create function public.promo(j jsonb) returns jsonb language sql as $$ select cost_promo_simulate(jsonb_build_object('branch_id','00000000-0000-0000-0000-0000000000d1','lines',jsonb_build_array(jsonb_build_object('item_id',(select v from k where k='burger'),'qty',1))) || j) $$;
select t('BOGO on Grab', round((promo(jsonb_build_object('type','bogo','channel_id',ch('grabfood'),'orders',10,'lines',jsonb_build_array(jsonb_build_object('item_id',(select v from k where k='burger'),'qty',1,'free_qty',1))))->>'contribution')::numeric,2), 89-35.6-152);
select t('BOGO verdict', promo(jsonb_build_object('type','bogo','channel_id',ch('grabfood'),'lines',jsonb_build_array(jsonb_build_object('item_id',(select v from k where k='burger'),'qty',1,'free_qty',1))))->>'verdict', 'loss');
select t('10% off walk-in', round((promo(jsonb_build_object('type','percent','channel_id',ch('walk_in'),'discount_pct',10))->>'contribution')::numeric,2), 80.1-76);
select t('10% off verdict', promo(jsonb_build_object('type','percent','channel_id',ch('walk_in'),'discount_pct',10))->>'verdict', 'below_target');
select t('bundle price', round((promo(jsonb_build_object('type','bundle','channel_id',ch('walk_in'),'bundle_price',150,'lines',jsonb_build_array(jsonb_build_object('item_id',(select v from k where k='burger'),'qty',2))))->>'discount')::numeric,2), 28.00);
select t('P9 off', round((promo(jsonb_build_object('type','fixed','channel_id',ch('walk_in'),'discount_fixed',9))->>'contribution')::numeric,2), 4.00);
-- sales: costs frozen at the time
select t('sales dry run saves nothing', (cost_import('sales', jsonb_build_array(jsonb_build_object('date',(now() at time zone 'Asia/Manila')::date,'branch','Layover Hernan Cortes','channel','GrabFood','code','BUR-1','qty',10,'gross_sales',890)), true)->>'applied')::boolean, false);
select t('sales import', (cost_import('sales', jsonb_build_array(jsonb_build_object('date',(now() at time zone 'Asia/Manila')::date,'branch','DCA','channel','GrabFood','code','BUR-1','qty',10,'gross_sales',890)), false,'s.csv')->>'applied')::boolean, true);
select t('same day twice is refused', (cost_import('sales', jsonb_build_array(jsonb_build_object('date',(now() at time zone 'Asia/Manila')::date,'branch','DCA','channel','GrabFood','code','BUR-1','qty',10,'gross_sales',890)), false)->>'errors')::int, 1);
create function public.sc() returns numeric language sql as $$ select round((cost_sales('2020-01-01','2100-01-01')->'total'->0->>'contribution')::numeric,2) $$;
select t('contribution from actual sales', sc(), 890-356-760.00);
select cost_ingredient_save(beef() || '{"purchase_price":5000}') is not null;
select t('HISTORY UNCHANGED after a price jump', sc(), 890-356-760.00); select t('today''s cost did change', e(:D,'walk_in','ingredient_cost'), 250.0000);
select t('uncosted product is separate, not free', (select (cost_import('sales', jsonb_build_array(jsonb_build_object('date','2026-01-02','branch','PLZ','channel','takeout','product','Classic Brownies','qty',1,'gross_sales',130)), false)->'rows'->0->>'message')), 'no product cost yet');
select t('profit ignores uncosted', sc(), -226.00);
-- imports
select t('one bad row stops the file', (cost_import('ingredients','[{"name":"Sugar","purchase_price":180,"purchase_qty":1,"purchase_unit":"kg"},{"name":"Bad","purchase_unit":"bucket"}]',false)->>'applied')::boolean, false);
select t('good file goes in', (cost_import('ingredients','[{"name":"Sugar","purchase_price":180,"purchase_qty":1,"purchase_unit":"kg"},{"name":"Ground beef","purchase_unit":"kg","supplier":"New"}]',false)->>'applied')::boolean, true);
select t('blank cell keeps the price', (beef()->>'purchase_price')::numeric, 5000::numeric); select t('import keeps branch price', jsonb_array_length(beef()->'overrides'), 1);
select t('recipes in any order', cost_import('recipes','[{"code":"COF-1","component":"Sugar Syrup","qty":30,"unit":"g"},{"code":"COF-1","component":"UHT milk","qty":150,"unit":"g"},{"type":"sub-recipe","product":"Sugar Syrup","yield_qty":2,"yield_unit":"kg","component":"Sugar","qty":1,"unit":"kg"}]',false)->>'errors', '0');
select t('latte = syrup 2.70 + milk', (select round((x->>'ingredient_cost')::numeric,4) from jsonb_array_elements(cost_load()->'econ') x, jsonb_array_elements(cost_load()->'items') i where i->>'code'='COF-1' and x->>'item_id'=i->>'id' limit 1), round(2.7+15/1.03,4));
select cost_settings_save('{"settings":{"vat_pct":12},"targets":[{"category":"Meals - Flight Bites","target_food_pct":30,"critical_food_pct":40}]}');
select t('VAT taken once', e(:D,'walk_in','vat'), round(89*12/112.0,4)); select t('category target', e(:D,'walk_in','target_food_pct'), 30.0000);
select t('audit has entries', jsonb_array_length(cost_audit('2020-01-01','2100-01-01')) > 15, true);

-- ================================================================ ATTACKS
create temp table x(q text);
insert into x values ('cost_load()'),('cost_audit(''2020-01-01'',''2100-01-01'')'),('cost_channels(''00000000-0000-0000-0000-0000000000d1'')'),('cost_price_history()'),('cost_history(''2020-01-01'',''2100-01-01'')'),('cost_compare(''2100-01-01'')'),('cost_sales(''2020-01-01'',''2100-01-01'')'),('cost_promos()'),
 ('cost_sync_menu()'),('cost_sales_fill()'),('cost_log_export(''x'',1)'),('cost_settings_save(''{}'')'),('cost_ingredient_save(''{}'')'),('cost_ingredient_save(''{}'',true)'),('cost_item_save(''{}'')'),('cost_item_save(''{}'',true)'),('cost_item_get(gen_random_uuid())'),('cost_item_archive(gen_random_uuid(),true)'),('cost_ingredient_archive(gen_random_uuid(),true)'),
 ('cost_promo_simulate(''{}'')'),('cost_promo_save(null,''x'',''{}'')'),('cost_promo_archive(gen_random_uuid(),true)'),('cost_import(''ingredients'',''[]'')'),('cost_sales_remove(gen_random_uuid())');
grant select on x to anon, service_role;
reset role;
select t('every function is attacked', (select count(distinct proname) from pg_proc where proname like 'cost\_%' and pronamespace='public'::regnamespace), (select count(distinct split_part(q,'(',1)) + 1 from pg_temp.x));
update public.user_profiles set role='owner' where user_id='00000000-0000-0000-0000-000000000003';  -- a SECOND "owner" added in Staff Ops
create function public.attack(who text) returns void language plpgsql as $$ declare r record; begin
  perform t(who || ': access is false', cost_access(), false);
  for r in select q from pg_temp.x loop perform tf(who || ': ' || r.q, 'select ' || r.q, 'do not have access'); end loop; end $$;
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002"}'; select attack('manager');
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003"}'; select attack('second owner');
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ff"}'; select attack('unknown user');
set request.jwt.claims = '{}'; select attack('no user');
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"owner","user_metadata":{"role":"owner"}}'; select attack('manager with forged role claims');
do $$ declare r record; ro text; begin
  foreach ro in array array['anon','authenticated','service_role'] loop
    execute 'set local role ' || ro;
    for r in select c.relname from pg_class c where relnamespace = (select oid from pg_namespace where nspname='costing') and relkind in ('r','v') loop
      perform tf(ro || ' reads costing.' || r.relname, 'select * from costing.' || r.relname, 'permission denied for schema'); end loop;
    perform tf(ro || ' adds itself as owner', 'insert into costing.owners values (gen_random_uuid())', 'permission denied');
    perform tf(ro || ' skips the guard', 'select costing.econ_all()', 'permission denied');
  end loop;
  foreach ro in array array['anon','service_role'] loop execute 'set local role ' || ro;
    for r in select q from pg_temp.x loop perform tf(ro || ': ' || r.q, 'select ' || r.q, 'permission denied for function'); end loop;
    perform tf(ro || ': access', 'select cost_access()', 'permission denied for function'); end loop;
end $$;
reset role;
select t('nothing leaked to the shared audit log', (select count(*) from public.audit_logs), 0::bigint);
select t('no cost written to the menu', (select count(*) from public.club_products where unit_cost is not null), 0::bigint);
select t('no table grants', (select count(*) from information_schema.role_table_grants where table_schema='costing' and grantee in ('anon','authenticated','service_role','PUBLIC')), 0::bigint);
select tf('snapshots cannot be edited', 'update costing.snapshots set ingredient_cost=1', 'cannot be changed'); select tf('audit cannot be deleted', 'delete from costing.audit_log', 'cannot be changed'); select tf('price history cannot be wiped', 'truncate costing.price_history', 'cannot be changed');
update public.user_profiles set role='employee' where user_id='00000000-0000-0000-0000-000000000003';
select 'ALL PASSED' result;
