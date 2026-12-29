-- Realistic size: 110 products, 8 lines each, 80 ingredients, a month of sales. The live server stops anything over 8 seconds.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001"}';
insert into public.club_products (item_code,name,category,price) select 'P'||g,'Prod '||g,'Cat '||g%9,150 from generate_series(1,106) g;
select cost_sync_menu();
select cost_import('ingredients',(select jsonb_agg(jsonb_build_object('name','Ing '||g,'purchase_price',100+g,'purchase_qty',1,'purchase_unit','kg')) from generate_series(1,80) g),false)->>'applied';
\timing on
select cost_import('recipes',(select jsonb_agg(jsonb_build_object('code','P'||p,'component','Ing '||(1+(p*l)%80),'qty',10+l,'unit','g')) from generate_series(1,106) p, generate_series(1,8) l),false)->>'errors';
select length(cost_load()::text);
select length(cost_channels((select id from public.branches limit 1))::text);
select length(cost_ingredient_save('{"name":"Ing 81","purchase_price":5,"purchase_unit":"g"}',true)::text);
select cost_import('sales',(select jsonb_agg(jsonb_build_object('date','2026-11-'||lpad(d::text,2,'0'),'branch','DCA','channel','grabfood','code','P'||p,'qty',2,'gross_sales',300)) from generate_series(1,30) d, generate_series(1,100) p),false)->>'errors';
select length(cost_sales('2026-11-01','2026-11-30')::text);
