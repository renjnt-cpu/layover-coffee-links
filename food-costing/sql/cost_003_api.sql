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
