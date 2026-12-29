-- ---------------------------------------------------------------- promo simulator
-- input: {type, branch_id, channel_id, lines:[{item_id, qty, free_qty}], discount_pct, discount_fixed, bundle_price, orders, extra_cost}
create function costing.simulate(p jsonb) returns jsonb language plpgsql stable set search_path = costing, pg_temp as $$
declare b uuid := (p->>'branch_id')::uuid; ch channels; s settings; l jsonb; e record; q numeric; f numeric; listv numeric := 0; paid numeric := 0; cost numeric := 0; ing numeric := 0; lab numeric := 0; pk numeric := 0; free_ numeric := 0; items_ jsonb := '[]'; miss text[] := '{}';
  disc numeric; charged numeric; vat numeric; fee numeric; net numeric; contrib numeric; orders numeric; extra numeric; total numeric; tgt numeric := 0; base numeric; margin numeric; t text := coalesce(p->>'type', 'custom'); bp numeric; dp numeric; df numeric;
begin
  select * into s from settings; select * into ch from channels where id = (p->>'channel_id')::uuid; if not found then raise exception 'Choose a sales channel.'; end if;
  if not exists (select 1 from branches where branch_id = b) then raise exception 'Choose a branch.'; end if;
  if t not in ('bogo', 'percent', 'fixed', 'bundle', 'student', 'member', 'custom') then raise exception 'Unknown promotion type.'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'Add at least one product.'; end if;
  orders := coalesce(num(p, 'orders', 'Expected orders', 0, 1e7), 1); extra := coalesce(num(p, 'extra_cost', 'Other promo costs'), 0);
  for l in select * from jsonb_array_elements(p->'lines') loop
    q := coalesce(num(l, 'qty', 'Paid quantity', 0, 1000), 0); f := coalesce(num(l, 'free_qty', 'Free quantity', 0, 1000), 0);
    if q + f <= 0 then raise exception 'Every product needs a quantity.'; end if;
    select x.*, i.name || coalesce(' ' || i.variant, '') nm into e from econ(b, (l->>'item_id')::uuid) x join items i on i.id = x.item_id where x.channel_id = ch.id;
    if not found then raise exception 'One of the products is not sold at this branch on this channel.'; end if;
    if cardinality(e.missing) > 0 then miss := miss || (e.nm || ' (' || array_to_string(e.missing, '; ') || ')'); continue; end if;
    listv := listv + e.price * (q + f); paid := paid + e.price * q; free_ := free_ + e.price * f; ing := ing + e.ingredient_cost * (q + f); pk := pk + e.packaging_cost * (q + f); lab := lab + e.labor_cost * (q + f);
    tgt := tgt + e.target_margin_pct * e.price * (q + f);
    items_ := items_ || jsonb_build_object('name', e.nm, 'qty', q, 'free_qty', f, 'price', e.price, 'unit_cost', e.ingredient_cost + e.packaging_cost + e.labor_cost);
  end loop;
  if cardinality(miss) > 0 then return jsonb_build_object('incomplete', to_jsonb(miss)); end if;
  if listv = 0 then raise exception 'These products have no selling price.'; end if;
  cost := ing + pk + lab; tgt := tgt / listv;
  dp := coalesce(num(p, 'discount_pct', 'Discount %', 0, 100), 0); df := coalesce(num(p, 'discount_fixed', 'Discount'), 0); bp := num(p, 'bundle_price', 'Package price');
  if t in ('bundle', 'student') and bp is null then raise exception 'Enter the package price.'; end if;
  disc := free_ + case when bp is not null then greatest(paid - bp, 0) else least(paid, paid * dp / 100 + df) end;     -- one discount figure, taken once
  charged := listv - disc; vat := charged * s.vat_pct / (100 + s.vat_pct); fee := case s.commission_basis when 'before_discount' then listv else charged end * ch.commission_pct / 100;
  net := charged - vat; contrib := net - fee - cost; total := contrib * orders - extra; margin := 100 * total / nullif(net * orders, 0);
  -- the same customers buying only the paid items at normal price (or everything, when nothing is free)
  select sum(q2 * (e2.price * (1 - s.vat_pct / (100 + s.vat_pct)) - e2.price * ch.commission_pct / 100 - e2.ingredient_cost - e2.packaging_cost - e2.labor_cost)) into base
    from (select (x->>'item_id')::uuid iid, coalesce(num(x, 'qty', 'Quantity'), 0) q2 from jsonb_array_elements(p->'lines') x) z cross join lateral econ(b, z.iid) e2 where e2.channel_id = ch.id;
  return jsonb_build_object('items', items_, 'channel', ch.name, 'commission_pct', ch.commission_pct, 'list_value', listv, 'discount', disc, 'customer_pays', charged, 'vat', vat, 'net_sales', net, 'platform_fee', fee, 'ingredient_cost', ing, 'packaging_cost', pk, 'labor_cost', lab, 'product_cost', cost,
    'contribution', contrib, 'orders', orders, 'extra_cost', extra, 'total_revenue', net * orders, 'total_discount', disc * orders, 'total_fee', fee * orders, 'total_cost', cost * orders, 'total_contribution', total, 'margin_pct', margin, 'target_margin_pct', tgt, 'food_pct', 100 * ing / nullif(net, 0),
    'normal_contribution', base, 'orders_to_match', case when contrib > 0 and base > 0 then ceil((base * orders + extra) / contrib) end,
    'verdict', case when total < 0 or contrib < 0 then 'loss' when margin is null or margin < tgt then 'below_target' else 'ok' end);
end $$;
create function public.cost_promo_simulate(p jsonb) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$ begin perform guard(); return simulate(p); end $$;
create function public.cost_promos() returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$ begin perform guard(); return (select coalesce(jsonb_agg(to_jsonb(x) order by updated_at desc), '[]') from promos x); end $$;
create function public.cost_promo_save(p_id uuid, p_name text, p jsonb) returns uuid language plpgsql security definer set search_path = costing, pg_temp as $$
declare r jsonb; v uuid := p_id; old_ jsonb;
begin
  perform guard(); r := simulate(p);
  if r ? 'incomplete' then raise exception 'Finish costing these first: %', array_to_string(array(select jsonb_array_elements_text(r->'incomplete')), ', '); end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Give the promotion a name.'; end if;
  if v is null then insert into promos (name, input, result) values (left(btrim(p_name), 200), p, r) returning id into v;
  else select to_jsonb(x) into old_ from promos x where id = v; update promos set name = left(btrim(p_name), 200), input = p, result = r, updated_at = now() where id = v; if not found then raise exception 'Promotion not found.'; end if; end if;
  perform audit(case when p_id is null then 'created' else 'updated' end, 'promotion', v::text, p_name, old_, (select to_jsonb(x) from promos x where id = v));
  return v;
end $$;
create function public.cost_promo_archive(p_id uuid, p_archive boolean) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
begin perform guard(); update promos set is_archived = p_archive where id = p_id; perform audit(case when p_archive then 'archived' else 'restored' end, 'promotion', p_id::text, (select name from promos where id = p_id), null, null); end $$;

-- ---------------------------------------------------------------- sales
create function costing.cost_at(p_item uuid, p_branch uuid, p_date date) returns table (ingredient_cost numeric, packaging_cost numeric, labor_cost numeric, overhead_cost numeric, basis text) language sql stable set search_path = costing, pg_temp as $$
  select ingredient_cost, packaging_cost, labor_cost, overhead_cost, b from (
    (select s.*, 'snapshot' b, 1 o from snapshots s where s.item_id = p_item and s.branch_id = p_branch and (s.taken_at at time zone 'Asia/Manila')::date <= p_date order by s.id desc limit 1)
    union all (select s.*, 'estimated', 2 from snapshots s where s.item_id = p_item and s.branch_id = p_branch and s.ingredient_cost is not null order by s.id limit 1)) q
  where ingredient_cost is not null order by o limit 1 $$;

create view costing.sales_v as select s.*, i.name, i.variant, i.category, b.label branch, c.name channel, s.gross_sales - s.discount - s.vat net_sales, s.cost_basis <> 'missing' costed,
    s.qty * (s.unit_ingredient + s.unit_packaging + s.unit_labor) cogs, s.qty * s.unit_ingredient ingredient_total, s.qty * s.unit_overhead overhead_total
  from costing.sales s join costing.items i on i.id = s.item_id join costing.branches b on b.branch_id = s.branch_id join costing.channels c on c.id = s.channel_id;
revoke all on costing.sales_v from public, anon, authenticated, service_role;

create function costing.sales_sum(p_dim text, p_from date, p_to date, p_branch uuid, p_category text, p_item uuid) returns jsonb language sql stable set search_path = costing, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('gross_margin_pct', 100 * q.gross_profit / nullif(q.costed_net, 0), 'contribution_pct', 100 * q.contribution / nullif(q.costed_net, 0), 'food_pct', 100 * q.ingredients / nullif(q.costed_net, 0)) order by q.contribution desc nulls last), '[]') from (
    select case p_dim when 'item' then concat_ws(' ', name, variant) when 'category' then category when 'branch' then branch when 'channel' then channel when 'day' then sale_date::text else 'Total' end label, sum(qty) qty, sum(gross_sales) gross_sales, sum(discount) discount, sum(vat) vat, sum(net_sales) net_sales, sum(commission) commission,
      coalesce(sum(net_sales) filter (where costed), 0) costed_net, sum(net_sales) filter (where not costed) uncosted_net, sum(ingredient_total) ingredients, sum(cogs) cogs, sum(net_sales - cogs) gross_profit, sum(net_sales - commission - cogs) contribution, sum(overhead_total) overhead, coalesce(sum(net_sales) filter (where cost_basis = 'estimated'), 0) estimated_net
    from sales_v where sale_date between p_from and p_to and (p_branch is null or branch_id = p_branch) and (p_category is null or category = p_category) and (p_item is null or item_id = p_item) group by 1) q $$;

create function public.cost_sales(p_from date, p_to date, p_branch uuid default null, p_category text default null, p_item uuid default null) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
declare r jsonb := '{}'; d text;
begin
  perform guard();
  foreach d in array array['total', 'item', 'category', 'branch', 'channel', 'day'] loop r := r || jsonb_build_object(d, sales_sum(d, p_from, p_to, p_branch, p_category, p_item)); end loop;
  return r || jsonb_build_object('batches', (select coalesce(jsonb_agg(x), '[]') from (select b.id, b.created_at, b.file_name, b.row_count, min(s.sale_date) first_day, max(s.sale_date) last_day, sum(s.gross_sales) gross from sales_batches b join sales s on s.batch_id = b.id where b.removed_at is null group by b.id order by b.created_at desc limit 50) x));
end $$;

create function public.cost_sales_remove(p_batch uuid) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
declare b sales_batches; t jsonb;
begin
  perform guard(); select * into b from sales_batches where id = p_batch and removed_at is null; if not found then raise exception 'Import not found.'; end if;
  select jsonb_agg(to_jsonb(s)) into t from sales s where batch_id = p_batch;
  delete from sales where batch_id = p_batch; update sales_batches set removed_at = now() where id = p_batch;
  perform audit('removed', 'sales import', p_batch::text, b.file_name, t, null);
end $$;

-- Fills in costs only for sales that had none when they were imported. Costs already frozen are never touched.
create function public.cost_sales_fill() returns int language plpgsql security definer set search_path = costing, pg_temp as $$
declare n int;
begin
  perform guard();
  update sales s set unit_ingredient = c.ingredient_cost, unit_packaging = c.packaging_cost, unit_labor = c.labor_cost, unit_overhead = c.overhead_cost, cost_basis = c.basis
    from (select x.id, k.* from sales x cross join lateral cost_at(x.item_id, x.branch_id, x.sale_date) k where x.cost_basis = 'missing') c where c.id = s.id and s.cost_basis = 'missing';
  get diagnostics n = row_count;
  if n > 0 then perform audit('updated', 'sales', null, n || ' uncosted sales rows given a cost', null, null); end if;
  return n;
end $$;

-- ---------------------------------------------------------------- spreadsheet imports: all rows go in, or none do
create function costing.find_item(p_code text, p_name text, p_variant text, p_kind text) returns uuid language plpgsql stable set search_path = costing, pg_temp as $$
declare v uuid[];
begin
  if p_code is not null then select array_agg(id) into v from items where not is_archived and lower(code) = lower(p_code) and (p_kind is null or kind = p_kind); end if;
  if v is null and p_name is not null then select array_agg(id) into v from items where not is_archived and (p_kind is null or kind = p_kind) and ((lower(btrim(name)) = lower(p_name) and lower(coalesce(variant, '')) = lower(coalesce(p_variant, ''))) or (p_variant is null and lower(concat_ws(' ', name, variant)) = lower(p_name))); end if;
  if cardinality(v) > 1 then raise exception 'More than one product matches "%". Use the item code.', coalesce(p_code, p_name); end if;
  return v[1];
end $$;

create function public.cost_import(p_kind text, p_rows jsonb, p_dry boolean default true, p_file text default null, p_replace boolean default false) returns jsonb language plpgsql security definer set search_path = costing, pg_temp as $$
declare r jsonb; g record; n int := 0; bad int := 0; out_ jsonb := '[]'; v uuid; old_ jsonb; ls jsonb; w uuid; batch uuid; msg text; what text; d date; br uuid; ch channels; s settings; gs numeric; ds numeric; vt numeric; fe numeric; c record; ids jsonb := '{}'; ps int;
begin
  perform guard();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Import at most 3,000 rows at a time.'; end if;
  begin
    if p_kind = 'ingredients' then
      for r in select * from jsonb_array_elements(p_rows) loop
        n := n + 1;
        begin
          select id, ingredient_json(id) into v, old_ from ingredients where not is_archived and lower(btrim(name)) = lower(txt(r, 'name'));
          -- blank cells keep what is already saved
          if v is null then w := ingredient_write(jsonb_strip_nulls(r)); what := 'new'; else w := ingredient_write(old_ - 'branches' || (select coalesce(jsonb_object_agg(k, x), '{}') from jsonb_each(r) t(k, x) where nullif(btrim(x #>> '{}'), '') is not null)); what := case when ingredient_json(v) = old_ then 'no change' else 'updated' end; end if;
          out_ := out_ || jsonb_build_object('row', n, 'name', r->>'name', 'result', what);
        exception when others then get stacked diagnostics msg = message_text; bad := bad + 1; out_ := out_ || jsonb_build_object('row', n, 'name', r->>'name', 'result', 'error', 'message', msg); end;
      end loop;
    elsif p_kind = 'recipes' then
      -- pass 1 creates sub-recipe and product headers, pass 2 fills the lines, so a file may list them in any order
      for ps in 1..2 loop
        for g in select coalesce(lower(txt(x, 'code')), lower(concat_ws('|', txt(x, 'product'), txt(x, 'variant')))) k, jsonb_agg(x || jsonb_build_object('row', o) order by o) rs, min(o) o from jsonb_array_elements(p_rows) with ordinality t(x, o) group by 1 order by min(o) loop
          r := g.rs->0;
          begin
            if ps = 1 then
              v := find_item(txt(r, 'code'), txt(r, 'product'), txt(r, 'variant'), null);
              if v is null then
                if txt(r, 'product') is null then raise exception 'No product has the code "%".', coalesce(r->>'code', ''); end if;
                v := item_write(jsonb_build_object('kind', case when lower(coalesce(r->>'type', '')) like 'sub%' then 'sub' else 'product' end, 'code', r->>'code', 'name', r->>'product', 'variant', r->>'variant', 'category', r->>'category', 'yield_qty', r->>'yield_qty', 'yield_unit', coalesce(txt(r, 'yield_unit'), 'pcs'), 'selling_price', r->>'selling_price'));
                ids := ids || jsonb_build_object(g.k, jsonb_build_object('id', v, 'what', 'new'));
              else ids := ids || jsonb_build_object(g.k, jsonb_build_object('id', v, 'what', 'updated')); end if;
            elsif ids ? g.k then
              v := (ids->g.k->>'id')::uuid; old_ := item_json(v); ls := '[]';
              for r in select * from jsonb_array_elements(g.rs) loop
                n := (r->>'row')::int;
                if txt(r, 'component') is null then raise exception 'Row %: the ingredient is blank.', n; end if;
                w := (select id from ingredients where not is_archived and lower(btrim(name)) = lower(txt(r, 'component')));
                if w is not null then ls := ls || jsonb_build_object('ingredient_id', w, 'qty', r->>'qty', 'unit', r->>'unit');
                else w := (select id from items where kind = 'sub' and not is_archived and lower(btrim(name)) = lower(txt(r, 'component')) limit 1);
                  if w is null then raise exception 'Row %: "%" is not in your ingredients or sub-recipes.', n, r->>'component'; end if;
                  ls := ls || jsonb_build_object('sub_id', w, 'qty', r->>'qty', 'unit', r->>'unit'); end if;
              end loop;
              r := g.rs->0;
              perform item_write(old_ || jsonb_strip_nulls(jsonb_build_object('yield_qty', txt(r, 'yield_qty'), 'yield_unit', txt(r, 'yield_unit'), 'selling_price', txt(r, 'selling_price'), 'category', txt(r, 'category'))) || jsonb_build_object('lines', ls));
              out_ := out_ || jsonb_build_object('row', g.o, 'name', concat_ws(' ', old_->>'name', old_->>'variant'), 'result', ids->g.k->>'what', 'message', jsonb_array_length(ls) || ' lines');
            end if;
          exception when others then get stacked diagnostics msg = message_text; bad := bad + 1; ids := ids - g.k; out_ := out_ || jsonb_build_object('row', g.o, 'name', concat_ws(' ', coalesce(r->>'product', r->>'code'), r->>'variant'), 'result', 'error', 'message', msg); end;
        end loop;
      end loop;
    elsif p_kind = 'sales' then
      select * into s from settings;
      insert into sales_batches (created_by, file_name, row_count) values (auth.uid(), left(p_file, 200), jsonb_array_length(p_rows)) returning id into batch;
      for r in select * from jsonb_array_elements(p_rows) loop
        n := n + 1;
        begin
          begin d := (r->>'date')::date; exception when others then raise exception 'The date "%" is not valid. Use YYYY-MM-DD.', r->>'date'; end;
          if d is null then raise exception 'The date is blank.'; end if;
          if d > (now() at time zone 'Asia/Manila')::date then raise exception 'The date % is in the future.', d; end if;
          br := (select b.branch_id from branches b join public.branches p on p.id = b.branch_id where lower(txt(r, 'branch')) in (lower(b.label), lower(p.name), lower(p.code))); if br is null then raise exception 'Unknown branch "%".', r->>'branch'; end if;
          select * into ch from channels where lower(name) = lower(txt(r, 'channel')) or code = lower(txt(r, 'channel')); if not found then raise exception 'Unknown sales channel "%".', r->>'channel'; end if;
          v := find_item(txt(r, 'code'), txt(r, 'product'), txt(r, 'variant'), 'product'); if v is null then raise exception 'Unknown product "%".', coalesce(txt(r, 'code'), r->>'product'); end if;
          gs := num(r, 'gross_sales', 'Gross sales'); ds := coalesce(num(r, 'discount', 'Discount'), 0); if gs is null then raise exception 'Gross sales is blank.'; end if;
          if ds > gs then raise exception 'The discount is bigger than the sale.'; end if;
          if num(r, 'qty', 'Quantity', 0.0001) is null then raise exception 'The quantity is blank.'; end if;
          vt := (gs - ds) * s.vat_pct / (100 + s.vat_pct); fe := coalesce(num(r, 'commission', 'Commission'), case s.commission_basis when 'before_discount' then gs else gs - ds end * ch.commission_pct / 100);
          if exists (select 1 from sales x where x.sale_date = d and x.branch_id = br and x.channel_id = ch.id and x.item_id = v and x.batch_id = batch) then
            update sales x set qty = x.qty + num(r, 'qty', 'Quantity'), gross_sales = x.gross_sales + gs, discount = x.discount + ds, vat = x.vat + vt, commission = x.commission + fe where x.sale_date = d and x.branch_id = br and x.channel_id = ch.id and x.item_id = v;
            out_ := out_ || jsonb_build_object('row', n, 'name', coalesce(r->>'product', r->>'code'), 'result', 'added to the same day'); continue;
          end if;
          if exists (select 1 from sales x where x.sale_date = d and x.branch_id = br and x.channel_id = ch.id and x.item_id = v) then
            if not p_replace then raise exception 'Sales for this product, branch, channel and day are already recorded. Tick "Replace" if this file corrects them.'; end if;
            perform audit('replaced', 'sales', null, d || ' ' || coalesce(r->>'product', r->>'code'), (select to_jsonb(x) from sales x where x.sale_date = d and x.branch_id = br and x.channel_id = ch.id and x.item_id = v), r);
            delete from sales x where x.sale_date = d and x.branch_id = br and x.channel_id = ch.id and x.item_id = v; what := 'replaced';
          else what := 'new'; end if;
          c := null; select * into c from cost_at(v, br, d);
          insert into sales (batch_id, sale_date, branch_id, channel_id, item_id, qty, gross_sales, discount, vat, commission, unit_ingredient, unit_packaging, unit_labor, unit_overhead, cost_basis)
            values (batch, d, br, ch.id, v, num(r, 'qty', 'Quantity', 0.0001), gs, ds, vt, fe, c.ingredient_cost, c.packaging_cost, c.labor_cost, c.overhead_cost, coalesce(c.basis, 'missing'));
          out_ := out_ || jsonb_build_object('row', n, 'name', coalesce(r->>'product', r->>'code'), 'result', what, 'message', case coalesce(c.basis, 'missing') when 'missing' then 'no product cost yet' when 'estimated' then 'before costing began: uses your first saved cost' end);
        exception when others then get stacked diagnostics msg = message_text; bad := bad + 1; out_ := out_ || jsonb_build_object('row', n, 'name', coalesce(r->>'product', r->>'code'), 'result', 'error', 'message', msg); end;
      end loop;
      perform audit('imported', 'sales import', batch::text, p_file, null, jsonb_build_object('rows', n));
    else raise exception 'Unknown import type.'; end if;
    if p_dry or bad > 0 then raise exception using errcode = 'ZZ001'; end if;
    if p_kind <> 'sales' then perform take_snapshots('Imported ' || p_kind); end if;
  exception when sqlstate 'ZZ001' then null; end;
  return jsonb_build_object('applied', not p_dry and bad = 0, 'errors', bad, 'rows', out_);
end $$;

-- ---------------------------------------------------------------- history and audit
create function public.cost_history(p_from date, p_to date, p_item uuid default null, p_branch uuid default null) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin
  perform guard();
  return (select coalesce(jsonb_agg(x), '[]') from (select s.id, s.taken_at, concat_ws(' ', i.name, i.variant) product, i.category, b.label branch, s.ingredient_cost, s.packaging_cost, s.labor_cost, s.overhead_cost, s.ingredient_cost + s.packaging_cost + s.labor_cost + s.overhead_cost production_cost, s.selling_price, s.reason,
      p.ingredient_cost + p.packaging_cost + p.labor_cost + p.overhead_cost previous_cost, p.selling_price previous_price
    from snapshots s join items i on i.id = s.item_id join branches b on b.branch_id = s.branch_id left join lateral (select * from snapshots q where q.item_id = s.item_id and q.branch_id = s.branch_id and q.id < s.id order by q.id desc limit 1) p on true
    where (s.taken_at at time zone 'Asia/Manila')::date between p_from and p_to and (p_item is null or s.item_id = p_item) and (p_branch is null or s.branch_id = p_branch) order by s.id desc limit 5000) x);
end $$;

-- Cost on a chosen past date next to the cost now.
create function public.cost_compare(p_date date) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin
  perform guard();
  return (select coalesce(jsonb_agg(jsonb_build_object('item_id', e->>'item_id', 'branch_id', e->>'branch_id', 'old_cost', o.ingredient_cost + o.packaging_cost + o.labor_cost + o.overhead_cost, 'old_price', o.selling_price, 'new_cost', (e->>'production_cost')::numeric, 'new_price', (e->>'price')::numeric)), '[]')
    from jsonb_array_elements(econ_all()) e cross join lateral (select * from snapshots s where s.item_id = (e->>'item_id')::uuid and s.branch_id = (e->>'branch_id')::uuid and (s.taken_at at time zone 'Asia/Manila')::date <= p_date order by s.id desc limit 1) o);
end $$;

create function public.cost_audit(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin
  perform guard();
  return (select coalesce(jsonb_agg(x), '[]') from (select a.id, a.at, coalesce(u.display_name, 'Owner') who, a.action, a.entity, a.name, a.before, a.after from audit_log a left join public.user_profiles u on u.user_id = a.actor
    where (a.at at time zone 'Asia/Manila')::date between p_from and p_to order by a.id desc limit 2000) x);
end $$;
create function public.cost_log_export(p_name text, p_rows int) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
begin perform guard(); perform audit('exported', 'report', null, left(p_name, 200) || ' (' || coalesce(p_rows, 0) || ' rows)', null, null); end $$;

-- ---------------------------------------------------------------- lock-down
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'costing' or (n.nspname = 'public' and p.proname like 'cost\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.nspname = 'public' then execute format('alter function %s set jit = off', f.sig); end if;   -- compiling these small queries takes far longer than running them
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;   -- signed-in only; guard() then lets in the owner alone
  end loop;
end $$;
notify pgrst, 'reload schema';
