-- Local stand-in for the parts of the live database this module touches (same grants and helper as production).
do $$ begin create role anon; create role authenticated; create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
alter default privileges in schema public grant all on tables to authenticated, service_role; alter default privileges in schema public grant execute on functions to authenticated, service_role;
create table public.branches (id uuid primary key default gen_random_uuid(), code text, name text, is_active boolean default true);
create table public.user_profiles (user_id uuid primary key, role text, display_name text, is_active boolean default true);
create table public.club_products (id uuid primary key default gen_random_uuid(), item_code text, name text not null, variant text, category text not null, price numeric not null, unit_cost numeric, is_active boolean not null default true);
revoke all on public.club_products, public.user_profiles from authenticated; grant select on public.user_profiles to authenticated; alter table public.user_profiles enable row level security;
create table public.audit_logs (id bigint generated always as identity, entity text, after jsonb);
create function public.is_owner() returns boolean language sql stable security definer set search_path to 'public' as $$ select coalesce((select role='owner' from user_profiles where user_id=auth.uid() and is_active), false) $$;
insert into branches (id, code, name) values ('00000000-0000-0000-0000-0000000000d1','DCA','Deca Homes'),('00000000-0000-0000-0000-0000000000b2','PLZ','Pelaez');
insert into user_profiles values ('00000000-0000-0000-0000-000000000001','owner','Owner'),('00000000-0000-0000-0000-000000000002','manager','Manager'),('00000000-0000-0000-0000-000000000003','employee','Barista');
insert into club_products (item_code,name,variant,category,price) values ('COF-1','Latte','12oz (Cold)','Coffee - Espresso Based',145),('COF-2','Latte','16oz (Cold)','Coffee - Espresso Based',155),('BUR-1','Classic Burger',null,'Meals - Flight Bites',89),('BAK-1','Classic Brownies',null,'Cabin Bakes',130);
