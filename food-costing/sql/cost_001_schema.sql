-- LAYOVER food costing, part 1: tables. Additive only: nothing that already exists is changed.
-- Everything lives in its own schema. The API does not expose it and no app role (anon, authenticated, service_role) gets any right on it.
-- The only way in is the public.cost_* functions (part 3), and each one first calls costing.guard().
create schema costing;
revoke all on schema costing from public;

-- The designated Owner account. No function can edit this list, so making someone else an "owner" in Staff Ops does NOT open costing to them.
create table costing.owners (user_id uuid primary key, added_at timestamptz not null default now());

create table costing.settings (
  id boolean primary key default true check (id),
  target_food_pct numeric not null default 35 check (target_food_pct > 0 and target_food_pct < 100),
  critical_food_pct numeric not null default 45 check (critical_food_pct > 0 and critical_food_pct <= 100),
  approach_pts numeric not null default 3 check (approach_pts >= 0 and approach_pts < 50),
  target_margin_pct numeric not null default 20 check (target_margin_pct >= 0 and target_margin_pct < 100),
  vat_pct numeric not null default 0 check (vat_pct >= 0 and vat_pct < 100),
  commission_basis text not null default 'after_discount' check (commission_basis in ('after_discount', 'before_discount')),
  price_alert_pct numeric not null default 5 check (price_alert_pct >= 0),
  price_alert_days int not null default 30 check (price_alert_days between 1 and 366),
  color_good text not null default '#15803d' check (color_good ~ '^#[0-9a-fA-F]{6}$'),
  color_warn text not null default '#b7791f' check (color_warn ~ '^#[0-9a-fA-F]{6}$'),
  color_bad text not null default '#b91c1c' check (color_bad ~ '^#[0-9a-fA-F]{6}$'),
  check (critical_food_pct >= target_food_pct));
insert into costing.settings default values;

create table costing.targets (
  category text primary key, target_food_pct numeric check (target_food_pct > 0 and target_food_pct < 100),
  critical_food_pct numeric check (critical_food_pct > 0 and critical_food_pct <= 100), target_margin_pct numeric check (target_margin_pct >= 0 and target_margin_pct < 100),
  check (critical_food_pct is null or target_food_pct is null or critical_food_pct >= target_food_pct));

create table costing.branches (
  branch_id uuid primary key references public.branches(id) on delete restrict, label text not null,
  labor_per_serving numeric check (labor_per_serving >= 0), overhead_per_serving numeric check (overhead_per_serving >= 0));

create table costing.channels (
  id uuid primary key default gen_random_uuid(), code text not null unique, name text not null, sort int not null default 100, is_active boolean not null default true,
  commission_pct numeric not null default 0 check (commission_pct >= 0 and commission_pct < 100),
  discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  discount_fixed numeric not null default 0 check (discount_fixed >= 0));
insert into costing.channels (code, name, sort, commission_pct) values
  ('walk_in', 'Walk-in / Dine-in', 1, 0), ('takeout', 'Takeout', 2, 0), ('grabfood', 'GrabFood', 3, 40), ('foodpanda', 'Foodpanda', 4, 40),
  ('promo', 'Promotional packages', 5, 0), ('voucher', 'Discounts and vouchers', 6, 0);

create table costing.ingredients (
  id uuid primary key default gen_random_uuid(), kind text not null default 'ingredient' check (kind in ('ingredient', 'packaging')),
  name text not null check (btrim(name) <> ''), category text, supplier text,
  purchase_price numeric check (purchase_price >= 0), purchase_qty numeric not null default 1 check (purchase_qty > 0),
  purchase_unit text not null check (purchase_unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  pack_size numeric check (pack_size > 0), pack_unit text check (pack_unit in ('kg', 'g', 'L', 'ml', 'pcs')),
  g_per_ml numeric check (g_per_ml > 0),
  yield_pct numeric not null default 100 check (yield_pct > 0 and yield_pct <= 100), wastage_pct numeric not null default 0 check (wastage_pct >= 0 and wastage_pct < 100),
  previous_price numeric, price_updated_at timestamptz, notes text, is_archived boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((pack_size is null) = (pack_unit is null)));
create unique index ingredients_name on costing.ingredients (lower(btrim(name))) where not is_archived;

create table costing.ingredient_branches (
  ingredient_id uuid not null references costing.ingredients(id), branch_id uuid not null references costing.branches(branch_id),
  purchase_price numeric check (purchase_price >= 0), yield_pct numeric check (yield_pct > 0 and yield_pct <= 100), wastage_pct numeric check (wastage_pct >= 0 and wastage_pct < 100),
  supplier text, primary key (ingredient_id, branch_id));

create table costing.price_history (
  id bigint generated always as identity primary key, ingredient_id uuid not null references costing.ingredients(id), branch_id uuid references costing.branches(branch_id),
  old_price numeric, new_price numeric, purchase_qty numeric, purchase_unit text, old_unit_price numeric, new_unit_price numeric, base_unit text,
  changed_at timestamptz not null default now(), changed_by uuid);
create index on costing.price_history (ingredient_id, changed_at desc);

-- Products and reusable sub-recipes (sauces, syrups, coffee bases, patties).
create table costing.items (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('product', 'sub')),
  club_product_id uuid unique references public.club_products(id) on delete set null,   -- link to the existing menu; costs are never written there
  code text, name text not null check (btrim(name) <> ''), variant text, category text not null default 'Uncategorized',
  branch_id uuid references costing.branches(branch_id),                               -- null = sold at every branch
  yield_qty numeric not null default 1 check (yield_qty > 0), yield_unit text not null default 'pcs' check (yield_unit in ('kg', 'g', 'L', 'ml', 'pcs')),
  g_per_ml numeric check (g_per_ml > 0), selling_price numeric check (selling_price >= 0),
  packaging_extra numeric check (packaging_extra >= 0), direct_labor numeric check (direct_labor >= 0), overhead numeric check (overhead >= 0),
  notes text, is_archived boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (kind = 'product' or (selling_price is null and packaging_extra is null and direct_labor is null and overhead is null)));
create unique index items_name on costing.items (kind, lower(btrim(name)), lower(btrim(coalesce(variant, ''))), coalesce(branch_id, '00000000-0000-0000-0000-000000000000')) where not is_archived;

create table costing.lines (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references costing.items(id), sort int not null default 0,
  ingredient_id uuid references costing.ingredients(id), sub_id uuid references costing.items(id),
  qty numeric not null check (qty > 0), unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  check ((ingredient_id is null) <> (sub_id is null)), check (sub_id is null or sub_id <> item_id));
create index on costing.lines (item_id); create index on costing.lines (ingredient_id); create index on costing.lines (sub_id);

create table costing.item_branches (
  item_id uuid not null references costing.items(id), branch_id uuid not null references costing.branches(branch_id), is_sold boolean not null default true,
  selling_price numeric check (selling_price >= 0), packaging_extra numeric check (packaging_extra >= 0), direct_labor numeric check (direct_labor >= 0), overhead numeric check (overhead >= 0),
  primary key (item_id, branch_id));
create table costing.channel_prices (
  item_id uuid not null references costing.items(id), channel_id uuid not null references costing.channels(id), branch_id uuid references costing.branches(branch_id),
  price numeric not null check (price >= 0), unique nulls not distinct (item_id, channel_id, branch_id));

-- Frozen costs. A new row is added whenever a product's cost or price changes; rows are never edited.
create table costing.snapshots (
  id bigint generated always as identity primary key, taken_at timestamptz not null default now(), item_id uuid not null references costing.items(id), branch_id uuid not null references costing.branches(branch_id),
  ingredient_cost numeric, packaging_cost numeric, labor_cost numeric, overhead_cost numeric, selling_price numeric, reason text, taken_by uuid);
create index on costing.snapshots (item_id, branch_id, id desc);

-- Actual sales, one row per day/branch/channel/product. The costs in force on the sale date are frozen onto the row.
create table costing.sales_batches (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), created_by uuid, file_name text, row_count int, removed_at timestamptz);
create table costing.sales (
  id bigint generated always as identity primary key, batch_id uuid not null references costing.sales_batches(id), sale_date date not null,
  branch_id uuid not null references costing.branches(branch_id), channel_id uuid not null references costing.channels(id), item_id uuid not null references costing.items(id),
  qty numeric not null check (qty > 0), gross_sales numeric not null check (gross_sales >= 0), discount numeric not null default 0 check (discount >= 0 and discount <= gross_sales),
  vat numeric not null default 0, commission numeric not null default 0 check (commission >= 0),
  unit_ingredient numeric, unit_packaging numeric, unit_labor numeric, unit_overhead numeric,
  cost_basis text not null check (cost_basis in ('snapshot', 'estimated', 'missing')), unique (sale_date, branch_id, channel_id, item_id));

create table costing.promos (
  id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''), input jsonb not null, result jsonb not null,
  is_archived boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now());

-- Owner-only audit log. Separate on purpose: public.audit_logs can be read by managers.
create table costing.audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(), actor uuid, action text not null, entity text not null, entity_id text, name text, before jsonb, after jsonb);
create index on costing.audit_log (at desc);

create function costing.no_change() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'This history cannot be changed.'; end $$;
create trigger frozen before update or delete or truncate on costing.snapshots for each statement execute function costing.no_change();
create trigger frozen before update or delete or truncate on costing.price_history for each statement execute function costing.no_change();
create trigger frozen before update or delete or truncate on costing.audit_log for each statement execute function costing.no_change();

do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'costing' loop
    execute format('alter table costing.%I enable row level security', t.tablename);   -- no policies: even a mistaken grant would return nothing
    execute format('revoke all on costing.%I from public, anon, authenticated, service_role', t.tablename);
  end loop;
end $$;

insert into costing.branches (branch_id, label)
  select id, case code when 'DCA' then 'Layover Hernan Cortes' when 'PLZ' then 'Layover Pelaez' else name end from public.branches where is_active;
do $$ begin
  if (select count(*) from public.user_profiles where role = 'owner' and is_active) <> 1 then raise exception 'Expected exactly one active owner account.'; end if;
  insert into costing.owners (user_id) select user_id from public.user_profiles where role = 'owner' and is_active;
end $$;
