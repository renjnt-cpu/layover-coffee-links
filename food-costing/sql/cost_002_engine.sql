-- LAYOVER food costing, part 2: the calculations. One place, on the server; screens, reports and exports only show what this returns.
create function costing.guard() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_owner() or not exists (select 1 from costing.owners o where o.user_id = auth.uid()) then
    raise exception 'You do not have access to this.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function costing.unit_dim(u text) returns text language sql immutable set search_path = '' as $$
  select case when u in ('kg', 'g') then 'mass' when u in ('L', 'ml') then 'vol' when u = 'pcs' then 'count' when u = 'packs' then 'pack' end $$;
create function costing.unit_factor(u text) returns numeric language sql immutable set search_path = '' as $$ select case when u in ('kg', 'L') then 1000 when u is not null then 1 end::numeric $$;
create function costing.base_unit(d text) returns text language sql immutable set search_path = '' as $$ select case d when 'mass' then 'g' when 'vol' then 'ml' when 'count' then 'pcs' when 'pack' then 'packs' end $$;

-- Converts a quantity to the base unit of a dimension. Returns null when the units are not compatible. Weight <-> volume needs grams per ml.
create function costing.to_base(q numeric, u text, dim text, pack_size numeric, pack_unit text, g_per_ml numeric) returns numeric language plpgsql immutable set search_path = '' as $$
declare d text;
begin
  if u = 'packs' then
    if dim = 'pack' then return q; end if;
    if pack_size is null then return null; end if;
    q := q * pack_size; u := pack_unit;
  end if;
  d := costing.unit_dim(u); q := q * costing.unit_factor(u);
  if d = dim then return q; end if;
  if d = 'mass' and dim = 'vol' then return q / g_per_ml; end if;
  if d = 'vol' and dim = 'mass' then return q * g_per_ml; end if;
  return null;
end $$;

-- Cost per usable unit = purchase price / usable purchase quantity. Usable = bought x yield % x (1 - wastage %). Loss is applied here and nowhere else.
create function costing.ing_costs(p_branch uuid) returns table (ingredient_id uuid, dim text, price numeric, usable_qty numeric, unit_cost numeric, pack_size numeric, pack_unit text, g_per_ml numeric, yield_pct numeric, wastage_pct numeric, supplier text)
language sql stable set search_path = costing, pg_temp as $$
  select q.id, q.dim, q.price, q.usable, q.price / q.usable, q.pack_size, q.pack_unit, q.g_per_ml, q.y, q.w, q.supplier from (
    select i.id, d.dim, coalesce(b.purchase_price, i.purchase_price) price, i.pack_size, i.pack_unit, i.g_per_ml, coalesce(b.yield_pct, i.yield_pct) y, coalesce(b.wastage_pct, i.wastage_pct) w, coalesce(b.supplier, i.supplier) supplier,
      to_base(i.purchase_qty, i.purchase_unit, d.dim, i.pack_size, i.pack_unit, i.g_per_ml) * coalesce(b.yield_pct, i.yield_pct) / 100 * (1 - coalesce(b.wastage_pct, i.wastage_pct) / 100) usable
    from ingredients i cross join lateral (select unit_dim(case when i.purchase_unit = 'packs' and i.pack_unit is not null then i.pack_unit else i.purchase_unit end) dim) d
    left join ingredient_branches b on b.ingredient_id = i.id and b.branch_id = p_branch) q $$;

-- Cost of every recipe line, following sub-recipes down to bought ingredients. Products: per serving. Sub-recipes: per one yield unit.
-- Ingredient quantities are for the whole recipe (divided by the yield); packaging quantities are per serving.
create function costing.calc_lines(p_branch uuid, p_root uuid default null) returns table (root uuid, line_id uuid, is_pack boolean, cost numeric, missing text)
language sql stable set search_path = costing, pg_temp as $$
  with recursive ic as materialized (select * from ing_costs(p_branch)),
  x as (
    select i.id root, l.id line_id, l.ingredient_id, l.sub_id, l.unit, l.qty / case when g.kind = 'packaging' then 1 else i.yield_qty end amt, 1 depth
      from items i join lines l on l.item_id = i.id left join ingredients g on g.id = l.ingredient_id where p_root is null or i.id = p_root
    union all
    select x.root, x.line_id, l.ingredient_id, l.sub_id, l.unit, l.qty * to_base(x.amt, x.unit, unit_dim(s.yield_unit), null, null, s.g_per_ml) / (s.yield_qty * unit_factor(s.yield_unit)), x.depth + 1
      from x join items s on s.id = x.sub_id join lines l on l.item_id = s.id where x.depth < 12)
  select x.root, x.line_id, g.kind = 'packaging', to_base(x.amt, x.unit, ic.dim, ic.pack_size, ic.pack_unit, ic.g_per_ml) * ic.unit_cost,
    case when ic.unit_cost is null then g.name || ': no purchase price yet' when to_base(x.amt, x.unit, ic.dim, ic.pack_size, ic.pack_unit, ic.g_per_ml) is null then g.name || ': units do not match' end
    from x join ingredients g on g.id = x.ingredient_id join ic on ic.ingredient_id = g.id
  union all
  select x.root, x.line_id, false, null, s.name || ': sub-recipe is empty' from x join items s on s.id = x.sub_id where not exists (select 1 from lines l where l.item_id = s.id) $$;

create function costing.calc(p_branch uuid, p_root uuid default null) returns table (item_id uuid, ingredient_cost numeric, packaging_cost numeric, labor_cost numeric, overhead_cost numeric, missing text[])
language sql stable set search_path = costing, pg_temp as $$
  select i.id, case when m.missing is null then coalesce(m.ing, 0) end, case when m.missing is null then coalesce(m.pack, 0) + coalesce(ib.packaging_extra, i.packaging_extra, 0) end,
    case when i.kind = 'product' then coalesce(ib.direct_labor, i.direct_labor, b.labor_per_serving, 0) else 0 end, case when i.kind = 'product' then coalesce(ib.overhead, i.overhead, b.overhead_per_serving, 0) else 0 end,
    coalesce(m.missing, '{}')
  from items i join branches b on b.branch_id = p_branch left join item_branches ib on ib.item_id = i.id and ib.branch_id = p_branch
  left join (select c.root, sum(c.cost) filter (where not c.is_pack) ing, sum(c.cost) filter (where c.is_pack) pack, array_agg(distinct c.missing) filter (where c.missing is not null) missing, count(*) filter (where not c.is_pack) n
      from calc_lines(p_branch, p_root) c group by c.root) m0 on m0.root = i.id
  cross join lateral (select m0.ing, m0.pack, case when coalesce(m0.n, 0) = 0 then array['No recipe yet'] else m0.missing end missing) m
  where p_root is null or i.id = p_root $$;

-- Most specific price wins: branch + channel, then channel, then branch, then the product's own price, then the existing Layover menu price.
create function costing.price_of(p_item uuid, p_branch uuid, p_channel uuid) returns numeric language sql stable set search_path = costing, pg_temp as $$
  select coalesce((select price from channel_prices where item_id = p_item and channel_id = p_channel and branch_id = p_branch), (select price from channel_prices where item_id = p_item and channel_id = p_channel and branch_id is null),
    (select selling_price from item_branches where item_id = p_item and branch_id = p_branch), i.selling_price, (select price from public.club_products where id = i.club_product_id)) from items i where i.id = p_item $$;

-- Profit per serving, per channel. Each deduction is taken once:
--   net sales = price - discount - VAT;  gross profit = net sales - (ingredients + packaging + direct labor)
--   contribution = net sales - platform fee - (ingredients + packaging + direct labor).  Overhead only appears in total production cost and profit after overhead.
create function costing.econ(p_branch uuid, p_item uuid default null) returns table (item_id uuid, branch_id uuid, channel_id uuid, price numeric, discount numeric, vat numeric, commission numeric, net_sales numeric, net_revenue numeric,
  ingredient_cost numeric, packaging_cost numeric, labor_cost numeric, overhead_cost numeric, production_cost numeric, gross_profit numeric, contribution numeric, after_overhead numeric,
  food_pct numeric, gross_margin_pct numeric, contribution_pct numeric, target_food_pct numeric, critical_food_pct numeric, target_margin_pct numeric, suggested_price numeric, status text, below_margin boolean, missing text[])
language sql stable set search_path = costing, pg_temp as $$
  with s as (select * from settings), c as materialized (select * from calc(p_branch, p_item)),
  a as materialized (select i.id, ch.id ch, i.category, p.price, least(p.price, p.price * ch.discount_pct / 100 + ch.discount_fixed) disc, ch.commission_pct, c.*
    from items i join c on c.item_id = i.id cross join channels ch cross join lateral (select price_of(i.id, p_branch, ch.id) price) p left join item_branches ib on ib.item_id = i.id and ib.branch_id = p_branch
    where i.kind = 'product' and not i.is_archived and ch.is_active and (i.branch_id is null or i.branch_id = p_branch) and coalesce(ib.is_sold, true)),
  n as materialized (select a.*, (a.price - a.disc) * s.vat_pct / (100 + s.vat_pct) v, case s.commission_basis when 'before_discount' then a.price else a.price - a.disc end * a.commission_pct / 100 fee,
      a.ingredient_cost + a.packaging_cost + a.labor_cost cogs, a.price / (1 + s.vat_pct / 100) price_ex, coalesce(t.target_food_pct, s.target_food_pct) tf, greatest(coalesce(t.critical_food_pct, s.critical_food_pct), coalesce(t.target_food_pct, s.target_food_pct)) cf,
      coalesce(t.target_margin_pct, s.target_margin_pct) tm, s.approach_pts, s.vat_pct from a cross join s left join targets t on t.category = a.category),
  r as materialized (select n.*, price - disc - v ns, price - disc - v - cogs gp, price - disc - v - fee - cogs cp, 100 * ingredient_cost / nullif(price_ex, 0) fp from n)
  select id, p_branch, ch, price, disc, v, fee, ns, ns - fee, ingredient_cost, packaging_cost, labor_cost, overhead_cost, cogs + overhead_cost, gp, cp, cp - overhead_cost, fp, 100 * gp / nullif(ns, 0), 100 * cp / nullif(ns, 0),
    tf, cf, tm, ingredient_cost / (tf / 100) * (1 + vat_pct / 100),
    case when cardinality(missing) > 0 or price is null then 'incomplete' when cp < 0 or fp is null or fp >= cf then 'bad' when fp >= tf - approach_pts then 'warn' else 'good' end,
    coalesce(100 * cp / nullif(ns, 0) < tm, cp is not null), case when price is null then missing || 'No selling price'::text else missing end
  from r $$;

create function costing.audit(p_action text, p_entity text, p_id text, p_name text, p_before jsonb, p_after jsonb) returns void language plpgsql set search_path = costing, pg_temp as $$
begin
  if p_before is not distinct from p_after and p_before is not null then return; end if;
  insert into audit_log (actor, action, entity, entity_id, name, before, after) values (auth.uid(), p_action, p_entity, p_id, p_name, p_before, p_after);
end $$;

-- Keeps price history no matter which function changes a price. Compared per base unit, so buying a bigger pack is not mistaken for an increase.
create function costing.price_trigger() returns trigger language plpgsql set search_path = costing, pg_temp as $$
declare i ingredients; o_price numeric; n_price numeric; o_unit numeric; n_unit numeric; br uuid; dim_ text; o_dim text;
begin
  if tg_table_name = 'ingredients' then
    i := new; n_price := new.purchase_price;
    if tg_op = 'UPDATE' then
      o_price := old.purchase_price; o_dim := unit_dim(case when old.purchase_unit = 'packs' and old.pack_unit is not null then old.pack_unit else old.purchase_unit end);
      o_unit := o_price / to_base(old.purchase_qty, old.purchase_unit, o_dim, old.pack_size, old.pack_unit, null);
    end if;
  else
    select * into i from ingredients where id = coalesce(new.ingredient_id, old.ingredient_id); br := coalesce(new.branch_id, old.branch_id);
    n_price := coalesce(case when tg_op <> 'DELETE' then new.purchase_price end, i.purchase_price); o_price := coalesce(case when tg_op <> 'INSERT' then old.purchase_price end, i.purchase_price);
  end if;
  dim_ := unit_dim(case when i.purchase_unit = 'packs' and i.pack_unit is not null then i.pack_unit else i.purchase_unit end);
  n_unit := n_price / to_base(i.purchase_qty, i.purchase_unit, dim_, i.pack_size, i.pack_unit, null);
  if tg_table_name <> 'ingredients' then o_unit := o_price / to_base(i.purchase_qty, i.purchase_unit, dim_, i.pack_size, i.pack_unit, null); o_dim := dim_; end if;
  if (o_price is distinct from n_price or (o_unit is distinct from n_unit and tg_op = 'UPDATE')) and not (tg_op = 'INSERT' and tg_table_name = 'ingredients' and n_price is null) then
    if tg_table_name = 'ingredients' then new.previous_price := o_price; new.price_updated_at := now(); end if;
    if tg_op = 'INSERT' and tg_table_name = 'ingredients' then return new; end if;   -- first price is logged after the row exists
    insert into price_history (ingredient_id, branch_id, old_price, new_price, purchase_qty, purchase_unit, old_unit_price, new_unit_price, base_unit, changed_by)
      values (i.id, br, o_price, n_price, i.purchase_qty, i.purchase_unit, case when o_dim = dim_ then o_unit end, n_unit, base_unit(dim_), auth.uid());
  end if;
  return coalesce(new, old);
end $$;
create trigger price_change before insert or update on costing.ingredients for each row execute function costing.price_trigger();
create trigger price_change after insert or update or delete on costing.ingredient_branches for each row execute function costing.price_trigger();
create function costing.first_price() returns trigger language plpgsql set search_path = costing, pg_temp as $$
declare d text := unit_dim(case when new.purchase_unit = 'packs' and new.pack_unit is not null then new.pack_unit else new.purchase_unit end);
begin
  if new.purchase_price is not null then
    insert into price_history (ingredient_id, new_price, purchase_qty, purchase_unit, new_unit_price, base_unit, changed_by)
      values (new.id, new.purchase_price, new.purchase_qty, new.purchase_unit, new.purchase_price / to_base(new.purchase_qty, new.purchase_unit, d, new.pack_size, new.pack_unit, null), base_unit(d), auth.uid());
  end if;
  return null;
end $$;
create trigger first_price after insert on costing.ingredients for each row execute function costing.first_price();

-- Freezes the current cost of every product whose cost or price differs from its last snapshot.
create function costing.take_snapshots(p_reason text) returns int language plpgsql set search_path = costing, pg_temp as $$
declare b record; n int; total int := 0;
begin
  for b in select branch_id from branches loop
    insert into snapshots (item_id, branch_id, ingredient_cost, packaging_cost, labor_cost, overhead_cost, selling_price, reason, taken_by)
      select e.item_id, b.branch_id, round(e.ingredient_cost, 4), round(e.packaging_cost, 4), round(e.labor_cost, 4), round(e.overhead_cost, 4), e.price, p_reason, auth.uid()
      from econ(b.branch_id) e join channels c on c.id = e.channel_id and c.code = 'walk_in'
      left join lateral (select * from snapshots s where s.item_id = e.item_id and s.branch_id = b.branch_id order by s.id desc limit 1) l on true
      where (e.ingredient_cost is not null or l.ingredient_cost is not null)
        and (l.id is null or (l.ingredient_cost, l.packaging_cost, l.labor_cost, l.overhead_cost, l.selling_price) is distinct from (round(e.ingredient_cost, 4), round(e.packaging_cost, 4), round(e.labor_cost, 4), round(e.overhead_cost, 4), e.price));
    get diagnostics n = row_count; total := total + n;
  end loop;
  return total;
end $$;

-- Reads a number out of a request and gives a plain message when it is wrong.
create function costing.num(j jsonb, k text, label text, lo numeric default 0, hi numeric default 1e9) returns numeric language plpgsql immutable set search_path = '' as $$
declare t text := nullif(btrim(replace(replace(j->>k, ',', ''), '₱', '')), ''); v numeric;
begin
  if t is null then return null; end if;
  begin v := t::numeric; exception when others then raise exception '% must be a number (got "%").', label, left(t, 30); end;
  if v = 'NaN' or v < lo or v > hi then raise exception '% must be from % to %.', label, lo, hi; end if;
  return v;
end $$;
create function costing.txt(j jsonb, k text) returns text language sql immutable set search_path = '' as $$ select nullif(left(btrim(j->>k), 500), '') $$;
create function costing.unit(t text) returns text language plpgsql immutable set search_path = '' as $$
declare u text := case lower(btrim(t)) when 'kg' then 'kg' when 'kgs' then 'kg' when 'g' then 'g' when 'gram' then 'g' when 'grams' then 'g' when 'l' then 'L' when 'liter' then 'L' when 'liters' then 'L' when 'ml' then 'ml'
  when 'pc' then 'pcs' when 'pcs' then 'pcs' when 'piece' then 'pcs' when 'pieces' then 'pcs' when 'unit' then 'pcs' when 'serving' then 'pcs' when 'servings' then 'pcs' when 'pack' then 'packs' when 'packs' then 'packs' end;
begin
  if u is null then raise exception 'Unknown unit "%". Use kg, g, L, ml, pcs or packs.', coalesce(t, ''); end if;
  return u;
end $$;
