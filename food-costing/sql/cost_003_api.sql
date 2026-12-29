-- LAYOVER food costing, part 3: the only doors into the module. Every public.cost_* function starts with costing.guard() (cost_access just answers yes or no).
-- "Dry" calls do the real work, read the result, then undo it. So a preview can never disagree with the saved result.

create function public.cost_access() returns boolean language plpgsql stable security definer set search_path = '' as $$
begin perform costing.guard(); return true; exception when insufficient_privilege then return false; end $$;

create function costing.econ_all() returns jsonb language sql stable set search_path = costing, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(e) - 'channel_id'), '[]') from branches b cross join lateral econ(b.branch_id) e join channels c on c.id = e.channel_id where c.code = 'walk_in' $$;

create function public.cost_load() returns jsonb language plpgsql security definer set search_path = costing, pg_temp as $$
begin
  perform guard();
  perform take_snapshots('Menu price changed outside costing');
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from settings s), 'targets', (select coalesce(jsonb_agg(to_jsonb(t) order by category), '[]') from targets t),
    'channels', (select jsonb_agg(to_jsonb(c) order by sort, name) from channels c), 'branches', (select jsonb_agg(to_jsonb(b) order by label) from branches b),
    'ingredients', (select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object(
        'costs', (select jsonb_object_agg(b.branch_id, jsonb_build_object('price', c.price, 'unit_cost', c.unit_cost, 'usable_qty', c.usable_qty, 'unit', base_unit(c.dim), 'supplier', c.supplier)) from branches b cross join lateral ing_costs(b.branch_id) c where c.ingredient_id = i.id and i.id = c.ingredient_id),
        'overrides', (select coalesce(jsonb_agg(to_jsonb(x) - 'ingredient_id'), '[]') from ingredient_branches x where x.ingredient_id = i.id),
        'used_in', (select count(distinct l.item_id) from lines l join items t on t.id = l.item_id where l.ingredient_id = i.id and not t.is_archived)) order by i.name), '[]') from ingredients i),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object('menu_price', p.price, 'line_count', (select count(*) from lines l where l.item_id = i.id)) order by i.category, i.name, i.variant), '[]') from items i left join public.club_products p on p.id = i.club_product_id),
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('item_id', c.item_id, 'branch_id', b.branch_id, 'cost', c.ingredient_cost, 'missing', c.missing)), '[]') from branches b cross join lateral calc(b.branch_id) c join items i on i.id = c.item_id and i.kind = 'sub' and not i.is_archived),
    'econ', econ_all(),
    'price_changes', (select coalesce(jsonb_agg(to_jsonb(h) || jsonb_build_object('name', i.name, 'pct', 100 * (h.new_unit_price / nullif(h.old_unit_price, 0) - 1)) order by h.id desc), '[]') from price_history h join ingredients i on i.id = h.ingredient_id
        where h.old_unit_price is not null and h.changed_at > now() - make_interval(days => (select price_alert_days from settings))),
    'menu_unlinked', (select count(*) from public.club_products p where p.is_active and not exists (select 1 from items i where i.club_product_id = p.id)),
    'today', (now() at time zone 'Asia/Manila')::date);
end $$;

-- ---------------------------------------------------------------- ingredients
create function costing.ingredient_json(p uuid) returns jsonb language sql stable set search_path = costing, pg_temp as $$
  select to_jsonb(i) - '{created_at,updated_at,previous_price,price_updated_at}'::text[] || jsonb_build_object('branches', (select coalesce(jsonb_agg(to_jsonb(b) - 'ingredient_id' order by b.branch_id), '[]') from ingredient_branches b where b.ingredient_id = i.id)) from ingredients i where i.id = p $$;

create function costing.ingredient_write(j jsonb) returns uuid language plpgsql set search_path = costing, pg_temp as $$
declare v uuid := (j->>'id')::uuid; old_ jsonb; b jsonb; u text := unit(j->>'purchase_unit'); ps numeric; pu text;
begin
  if txt(j, 'name') is null then raise exception 'Name is required.'; end if;
  if u = 'packs' then ps := num(j, 'pack_size', 'Contents per pack', 0.0001); pu := case when ps is not null then unit(j->>'pack_unit') end; if pu = 'packs' then raise exception 'Contents per pack must be in kg, g, L, ml or pcs.'; end if; end if;
  if exists (select 1 from items where kind = 'sub' and not is_archived and lower(btrim(name)) = lower(txt(j, 'name'))) then raise exception 'A sub-recipe is already named "%".', txt(j, 'name'); end if;
  if exists (select 1 from ingredients where not is_archived and lower(btrim(name)) = lower(txt(j, 'name')) and id is distinct from v) then raise exception 'An ingredient named "%" already exists.', txt(j, 'name'); end if;
  if v is null then
    insert into ingredients (kind, name, category, supplier, purchase_price, purchase_qty, purchase_unit, pack_size, pack_unit, g_per_ml, yield_pct, wastage_pct, notes)
      values (coalesce(txt(j, 'kind'), 'ingredient'), txt(j, 'name'), txt(j, 'category'), txt(j, 'supplier'), num(j, 'purchase_price', 'Purchase price'), coalesce(num(j, 'purchase_qty', 'Purchase quantity', 0.0001), 1), u, ps, pu, num(j, 'g_per_ml', 'Grams per ml', 0.01, 20),
        coalesce(num(j, 'yield_pct', 'Usable yield %', 0.01, 100), 100), coalesce(num(j, 'wastage_pct', 'Wastage %', 0, 99.9), 0), txt(j, 'notes')) returning id into v;
  else
    old_ := ingredient_json(v); if old_ is null then raise exception 'Ingredient not found.'; end if;
    update ingredients set kind = coalesce(txt(j, 'kind'), 'ingredient'), name = txt(j, 'name'), category = txt(j, 'category'), supplier = txt(j, 'supplier'), purchase_price = num(j, 'purchase_price', 'Purchase price'),
      purchase_qty = coalesce(num(j, 'purchase_qty', 'Purchase quantity', 0.0001), 1), purchase_unit = u, pack_size = ps, pack_unit = pu, g_per_ml = num(j, 'g_per_ml', 'Grams per ml', 0.01, 20),
      yield_pct = coalesce(num(j, 'yield_pct', 'Usable yield %', 0.01, 100), 100), wastage_pct = coalesce(num(j, 'wastage_pct', 'Wastage %', 0, 99.9), 0), notes = txt(j, 'notes'), updated_at = now() where id = v;
  end if;
  if j ? 'branches' then
    delete from ingredient_branches x where x.ingredient_id = v and not exists (select 1 from jsonb_array_elements(j->'branches') e where (e->>'branch_id')::uuid = x.branch_id
      and (num(e, 'purchase_price', 'Branch price') is not null or num(e, 'yield_pct', 'Branch yield %', 0.01, 100) is not null or num(e, 'wastage_pct', 'Branch wastage %', 0, 99.9) is not null or txt(e, 'supplier') is not null));
    for b in select * from jsonb_array_elements(j->'branches') loop
      if num(b, 'purchase_price', 'Branch price') is null and num(b, 'yield_pct', 'Branch yield %', 0.01, 100) is null and num(b, 'wastage_pct', 'Branch wastage %', 0, 99.9) is null and txt(b, 'supplier') is null then continue; end if;
      insert into ingredient_branches (ingredient_id, branch_id, purchase_price, yield_pct, wastage_pct, supplier)
        values (v, (b->>'branch_id')::uuid, num(b, 'purchase_price', 'Branch price'), num(b, 'yield_pct', 'Branch yield %', 0.01, 100), num(b, 'wastage_pct', 'Branch wastage %', 0, 99.9), txt(b, 'supplier'))
        on conflict (ingredient_id, branch_id) do update set purchase_price = excluded.purchase_price, yield_pct = excluded.yield_pct, wastage_pct = excluded.wastage_pct, supplier = excluded.supplier;
    end loop;
  end if;
  perform audit(case when old_ is null then 'created' else 'updated' end, 'ingredient', v::text, txt(j, 'name'), old_, ingredient_json(v));
  return v;
end $$;

-- p_dry = true answers "what would this change do?" without saving it.
create function public.cost_ingredient_save(p jsonb, p_dry boolean default false) returns jsonb language plpgsql security definer set search_path = costing, pg_temp as $$
declare before_ jsonb; res jsonb; v uuid;
begin
  perform guard();
  before_ := econ_all();
  begin
    v := ingredient_write(p);
    select jsonb_build_object('id', v, 'costs', (select jsonb_agg(jsonb_build_object('branch_id', b.branch_id, 'unit_cost', c.unit_cost, 'usable_qty', c.usable_qty, 'unit', base_unit(c.dim))) from branches b cross join lateral ing_costs(b.branch_id) c where c.ingredient_id = v),
      'impact', (select coalesce(jsonb_agg(jsonb_build_object('item_id', a->>'item_id', 'branch_id', a->>'branch_id', 'name', i.name, 'variant', i.variant, 'old_cost', (o->>'production_cost')::numeric, 'new_cost', (a->>'production_cost')::numeric,
          'old_food_pct', (o->>'food_pct')::numeric, 'new_food_pct', (a->>'food_pct')::numeric, 'status', a->>'status', 'suggested_price', (a->>'suggested_price')::numeric, 'price', (a->>'price')::numeric)), '[]')
        from jsonb_array_elements(econ_all()) a join jsonb_array_elements(before_) o on o->>'item_id' = a->>'item_id' and o->>'branch_id' = a->>'branch_id' join items i on i.id = (a->>'item_id')::uuid
        where a->'production_cost' is distinct from o->'production_cost')) into res;
    if p_dry then raise exception using errcode = 'ZZ001'; end if;
    perform take_snapshots('Ingredient changed: ' || txt(p, 'name'));
  exception when sqlstate 'ZZ001' then null; end;
  return res;
end $$;

create function public.cost_ingredient_archive(p_id uuid, p_archive boolean) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
declare r ingredients; used text;
begin
  perform guard();
  select * into r from ingredients where id = p_id; if not found then raise exception 'Ingredient not found.'; end if;
  if p_archive then
    select string_agg(distinct i.name, ', ') into used from lines l join items i on i.id = l.item_id where l.ingredient_id = p_id and not i.is_archived;
    if used is not null then raise exception 'Still used in: %. Take it out of those recipes first.', left(used, 300); end if;
  elsif exists (select 1 from ingredients where not is_archived and id <> p_id and lower(btrim(name)) = lower(btrim(r.name))) then raise exception 'Another active ingredient already uses this name.'; end if;
  update ingredients set is_archived = p_archive, updated_at = now() where id = p_id;
  perform audit(case when p_archive then 'archived' else 'restored' end, 'ingredient', p_id::text, r.name, null, null);
end $$;

create function public.cost_price_history(p_ingredient uuid default null, p_from date default null, p_to date default null) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin
  perform guard();
  return (select coalesce(jsonb_agg(x order by (x->>'id')::bigint desc), '[]') from (select to_jsonb(h) || jsonb_build_object('name', i.name, 'supplier', i.supplier, 'branch', b.label, 'pct', 100 * (h.new_unit_price / nullif(h.old_unit_price, 0) - 1)) x
    from price_history h join ingredients i on i.id = h.ingredient_id left join branches b on b.branch_id = h.branch_id
    where (p_ingredient is null or h.ingredient_id = p_ingredient) and (p_from is null or (h.changed_at at time zone 'Asia/Manila')::date >= p_from) and (p_to is null or (h.changed_at at time zone 'Asia/Manila')::date <= p_to) order by h.id desc limit 2000) q);
end $$;

-- ---------------------------------------------------------------- products and sub-recipes
create function costing.item_json(p uuid) returns jsonb language sql stable set search_path = costing, pg_temp as $$
  select to_jsonb(i) - '{created_at,updated_at}'::text[] || jsonb_build_object('menu_price', (select price from public.club_products where id = i.club_product_id),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'sub_id', l.sub_id, 'name', coalesce(g.name, s.name), 'qty', l.qty, 'unit', l.unit) order by l.sort), '[]') from lines l left join ingredients g on g.id = l.ingredient_id left join items s on s.id = l.sub_id where l.item_id = i.id),
    'branches', (select coalesce(jsonb_agg(to_jsonb(b) - 'item_id' order by b.branch_id), '[]') from item_branches b where b.item_id = i.id),
    'prices', (select coalesce(jsonb_agg(to_jsonb(c) - 'item_id' order by c.channel_id, c.branch_id), '[]') from channel_prices c where c.item_id = i.id)) from items i where i.id = p $$;

create function costing.item_write(j jsonb) returns uuid language plpgsql set search_path = costing, pg_temp as $$
declare v uuid := (j->>'id')::uuid; k text; old_ jsonb; e jsonb; n int := 0; q numeric; u text; g ingredients; s items; yu text; nm text := txt(j, 'name');
begin
  k := coalesce((select kind from items where id = v), case when j->>'kind' = 'sub' then 'sub' else 'product' end);
  if nm is null then raise exception 'Name is required.'; end if;
  yu := case when k = 'product' then 'pcs' else unit(j->>'yield_unit') end;
  if yu = 'packs' then raise exception 'A sub-recipe yield must be in kg, g, L, ml or pcs.'; end if;
  if exists (select 1 from items where kind = k and not is_archived and id is distinct from v and lower(btrim(name)) = lower(nm) and lower(btrim(coalesce(variant, ''))) = lower(coalesce(txt(j, 'variant'), '')) and branch_id is not distinct from (j->>'branch_id')::uuid) then raise exception '"%" already exists.', concat_ws(' ', nm, txt(j, 'variant')); end if;
  if k = 'sub' and exists (select 1 from ingredients where not is_archived and lower(btrim(name)) = lower(nm)) then raise exception 'An ingredient is already named "%".', nm; end if;
  if v is null then
    insert into items (kind, name, yield_unit) values (k, nm, yu) returning id into v;
  else old_ := item_json(v); if old_ is null then raise exception 'Product not found.'; end if; end if;
  update items set name = nm, variant = txt(j, 'variant'), code = txt(j, 'code'), category = coalesce(txt(j, 'category'), 'Uncategorized'), branch_id = (j->>'branch_id')::uuid,
    yield_qty = coalesce(num(j, 'yield_qty', 'Recipe yield', 0.0001), 1), yield_unit = yu, g_per_ml = num(j, 'g_per_ml', 'Grams per ml', 0.01, 20), notes = txt(j, 'notes'),
    selling_price = case when k = 'product' then num(j, 'selling_price', 'Selling price') end, packaging_extra = case when k = 'product' then num(j, 'packaging_extra', 'Other packaging') end,
    direct_labor = case when k = 'product' then num(j, 'direct_labor', 'Direct labor') end, overhead = case when k = 'product' then num(j, 'overhead', 'Overhead') end, updated_at = now() where id = v;
  if j ? 'lines' then
    delete from lines where item_id = v;
    for e in select * from jsonb_array_elements(j->'lines') loop
      n := n + 1; q := num(e, 'qty', 'Quantity on line ' || n, 0.0001); u := unit(e->>'unit');
      if q is null then raise exception 'Quantity on line % is required.', n; end if;
      if e->>'ingredient_id' is not null then
        select * into g from ingredients where id = (e->>'ingredient_id')::uuid; if not found then raise exception 'Line %: ingredient not found.', n; end if;
        if g.is_archived then raise exception '% is archived. Restore it first.', g.name; end if;
        if k = 'sub' and g.kind = 'packaging' then raise exception 'Packaging (%) belongs on the finished product, not in a sub-recipe, so it is not counted twice.', g.name; end if;
        if to_base(1, u, unit_dim(case when g.purchase_unit = 'packs' and g.pack_unit is not null then g.pack_unit else g.purchase_unit end), g.pack_size, g.pack_unit, g.g_per_ml) is null then
          raise exception '% is bought in % and cannot be measured in %. Use a matching unit, set the contents per pack, or set grams per ml on the ingredient.', g.name, coalesce(g.pack_unit, g.purchase_unit), u; end if;
      else
        select * into s from items where id = (e->>'sub_id')::uuid and kind = 'sub'; if not found then raise exception 'Line %: choose an ingredient or a sub-recipe.', n; end if;
        if s.is_archived then raise exception '% is archived. Restore it first.', s.name; end if;
        if to_base(1, u, unit_dim(s.yield_unit), null, null, s.g_per_ml) is null then raise exception '% yields % and cannot be measured in %.', s.name, s.yield_unit, u; end if;
        if s.id = v then raise exception 'A recipe cannot contain itself.'; end if;
      end if;
      insert into lines (item_id, sort, ingredient_id, sub_id, qty, unit) values (v, n, (e->>'ingredient_id')::uuid, case when e->>'ingredient_id' is null then (e->>'sub_id')::uuid end, q, u);
    end loop;
    if exists (with recursive t(id, d) as (select sub_id, 1 from lines where item_id = v and sub_id is not null union select l.sub_id, d + 1 from t join lines l on l.item_id = t.id where l.sub_id is not null and d < 12) select 1 from t where id = v or d >= 12) then raise exception 'These sub-recipes contain each other in a loop.'; end if;
  end if;
  if k = 'product' and j ? 'branches' then
    delete from item_branches where item_id = v;
    insert into item_branches (item_id, branch_id, is_sold, selling_price, packaging_extra, direct_labor, overhead)
      select v, (b->>'branch_id')::uuid, coalesce((b->>'is_sold')::boolean, true), num(b, 'selling_price', 'Branch price'), num(b, 'packaging_extra', 'Branch packaging'), num(b, 'direct_labor', 'Branch labor'), num(b, 'overhead', 'Branch overhead') from jsonb_array_elements(j->'branches') b;
  end if;
  if k = 'product' and j ? 'prices' then
    delete from channel_prices where item_id = v;
    insert into channel_prices (item_id, channel_id, branch_id, price) select v, (c->>'channel_id')::uuid, (c->>'branch_id')::uuid, num(c, 'price', 'Channel price') from jsonb_array_elements(j->'prices') c where num(c, 'price', 'Channel price') is not null;
  end if;
  perform audit(case when old_ is null then 'created' else 'updated' end, case k when 'sub' then 'sub-recipe' else 'product' end, v::text, concat_ws(' ', nm, txt(j, 'variant')), old_, item_json(v));
  return v;
end $$;

create function public.cost_item_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin perform guard(); return item_json(p_id); end $$;

create function public.cost_item_save(p jsonb, p_dry boolean default false) returns jsonb language plpgsql security definer set search_path = costing, pg_temp as $$
declare v uuid; res jsonb;
begin
  perform guard();
  begin
    v := item_write(p);
    select jsonb_build_object('id', v,
      'costs', (select jsonb_agg(to_jsonb(c) || jsonb_build_object('branch_id', b.branch_id)) from branches b cross join lateral calc(b.branch_id, v) c),
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('branch_id', b.branch_id, 'sort', l.sort, 'cost', x.cost, 'missing', x.missing)), '[]') from branches b cross join lateral (select line_id, case when count(*) = count(cost) then sum(cost) end cost, min(missing) missing from calc_lines(b.branch_id, v) group by line_id) x join lines l on l.id = x.line_id),
      'econ', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from branches b cross join lateral econ(b.branch_id, v) e)) into res;
    if p_dry then raise exception using errcode = 'ZZ001'; end if;
    perform take_snapshots('Recipe changed: ' || txt(p, 'name'));
  exception when sqlstate 'ZZ001' then null; end;
  return res;
end $$;

create function public.cost_item_archive(p_id uuid, p_archive boolean) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
declare r items; used text;
begin
  perform guard();
  select * into r from items where id = p_id; if not found then raise exception 'Product not found.'; end if;
  if p_archive then
    select string_agg(distinct i.name, ', ') into used from lines l join items i on i.id = l.item_id where l.sub_id = p_id and not i.is_archived;
    if used is not null then raise exception 'Still used in: %. Take it out of those recipes first.', left(used, 300); end if;
  else
    if exists (select 1 from items i where not i.is_archived and i.id <> p_id and i.kind = r.kind and lower(btrim(i.name)) = lower(btrim(r.name)) and lower(btrim(coalesce(i.variant, ''))) = lower(btrim(coalesce(r.variant, ''))) and i.branch_id is not distinct from r.branch_id) then raise exception 'Another active one already uses this name.'; end if;
    if exists (select 1 from lines l left join ingredients g on g.id = l.ingredient_id left join items s on s.id = l.sub_id where l.item_id = p_id and (g.is_archived or s.is_archived)) then raise exception 'This recipe uses something that is archived. Restore that first.'; end if;
  end if;
  update items set is_archived = p_archive, updated_at = now() where id = p_id;
  perform audit(case when p_archive then 'archived' else 'restored' end, case r.kind when 'sub' then 'sub-recipe' else 'product' end, p_id::text, concat_ws(' ', r.name, r.variant), null, null);
end $$;

-- Brings in products from the existing Layover menu that are not here yet. Prices stay linked to the menu; the menu itself is not changed.
create function public.cost_sync_menu() returns int language plpgsql security definer set search_path = costing, pg_temp as $$
declare n int;
begin
  perform guard();
  insert into items (kind, club_product_id, code, name, variant, category) select 'product', p.id, p.item_code, p.name, p.variant, p.category from public.club_products p
    where p.is_active and not exists (select 1 from items i where i.club_product_id = p.id) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then perform audit('created', 'product', null, n || ' products brought in from the menu', null, null); end if;
  return n;
end $$;

create function public.cost_channels(p_branch uuid) returns jsonb language plpgsql stable security definer set search_path = costing, pg_temp as $$
begin perform guard(); return (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from econ(p_branch) e); end $$;

-- ---------------------------------------------------------------- settings
create function costing.settings_json() returns jsonb language sql stable set search_path = costing, pg_temp as $$
  select jsonb_build_object('settings', (select to_jsonb(s) - 'id' from settings s), 'targets', (select jsonb_agg(to_jsonb(t) order by category) from targets t), 'channels', (select jsonb_agg(to_jsonb(c) order by code) from channels c), 'branches', (select jsonb_agg(to_jsonb(b) order by branch_id) from branches b)) $$;

create function public.cost_settings_save(p jsonb) returns void language plpgsql security definer set search_path = costing, pg_temp as $$
declare old_ jsonb; s jsonb := p->'settings'; e jsonb;
begin
  perform guard();
  old_ := settings_json();
  if s is not null then
    if num(s, 'critical_food_pct', 'Critical food cost %', 0.01, 100) < num(s, 'target_food_pct', 'Target food cost %', 0.01, 99.9) then raise exception 'The critical food cost %% must not be lower than the target.'; end if;
    update settings set target_food_pct = coalesce(num(s, 'target_food_pct', 'Target food cost %', 0.01, 99.9), target_food_pct), critical_food_pct = coalesce(num(s, 'critical_food_pct', 'Critical food cost %', 0.01, 100), critical_food_pct),
      approach_pts = coalesce(num(s, 'approach_pts', 'Early warning points', 0, 49), approach_pts), target_margin_pct = coalesce(num(s, 'target_margin_pct', 'Target contribution margin %', 0, 99.9), target_margin_pct),
      vat_pct = coalesce(num(s, 'vat_pct', 'VAT %', 0, 99), vat_pct), commission_basis = coalesce(txt(s, 'commission_basis'), commission_basis), price_alert_pct = coalesce(num(s, 'price_alert_pct', 'Price increase alert %', 0, 1000), price_alert_pct),
      price_alert_days = coalesce(num(s, 'price_alert_days', 'Alert window (days)', 1, 366)::int, price_alert_days), color_good = coalesce(txt(s, 'color_good'), color_good), color_warn = coalesce(txt(s, 'color_warn'), color_warn), color_bad = coalesce(txt(s, 'color_bad'), color_bad) where id;
  end if;
  for e in select * from jsonb_array_elements(coalesce(p->'targets', '[]')) loop
    if num(e, 'critical_food_pct', 'Critical %', 0.01, 100) < num(e, 'target_food_pct', 'Target %', 0.01, 99.9) then raise exception '%: the critical % must not be lower than the target.', e->>'category', '%'; end if;
    insert into targets values (txt(e, 'category'), num(e, 'target_food_pct', 'Target %', 0.01, 99.9), num(e, 'critical_food_pct', 'Critical %', 0.01, 100), num(e, 'target_margin_pct', 'Margin %', 0, 99.9))
      on conflict (category) do update set target_food_pct = excluded.target_food_pct, critical_food_pct = excluded.critical_food_pct, target_margin_pct = excluded.target_margin_pct;
  end loop;
  for e in select * from jsonb_array_elements(coalesce(p->'channels', '[]')) loop
    if txt(e, 'name') is null then raise exception 'Every sales channel needs a name.'; end if;
    if e->>'id' is null then
      insert into channels (code, name, commission_pct, discount_pct, discount_fixed) values ('c_' || left(replace(gen_random_uuid()::text, '-', ''), 10), txt(e, 'name'), coalesce(num(e, 'commission_pct', 'Commission %', 0, 99.9), 0), coalesce(num(e, 'discount_pct', 'Discount %', 0, 100), 0), coalesce(num(e, 'discount_fixed', 'Fixed discount'), 0));
    else
      if (e->>'is_active')::boolean is false and exists (select 1 from channels where id = (e->>'id')::uuid and code = 'walk_in') then raise exception 'Walk-in / Dine-in is the reference channel and must stay on.'; end if;
      update channels set name = txt(e, 'name'), commission_pct = coalesce(num(e, 'commission_pct', 'Commission %', 0, 99.9), 0), discount_pct = coalesce(num(e, 'discount_pct', 'Discount %', 0, 100), 0), discount_fixed = coalesce(num(e, 'discount_fixed', 'Fixed discount'), 0), is_active = coalesce((e->>'is_active')::boolean, true) where id = (e->>'id')::uuid;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(coalesce(p->'branches', '[]')) loop
    update branches set label = coalesce(txt(e, 'label'), label), labor_per_serving = num(e, 'labor_per_serving', 'Labor per serving'), overhead_per_serving = num(e, 'overhead_per_serving', 'Overhead per serving') where branch_id = (e->>'branch_id')::uuid;
  end loop;
  perform audit('updated', 'settings', null, 'Costing settings', old_, settings_json());
  perform take_snapshots('Settings changed');
end $$;
