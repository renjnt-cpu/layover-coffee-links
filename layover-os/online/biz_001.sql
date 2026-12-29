-- LAYOVER business dashboard storage. Additive only: nothing that already exists is changed.
-- The tables sit in their own schema, which the API does not expose, and no app role has any right on them.
-- The only doors are public.biz_load and public.biz_save. Both start with costing.guard(): the designated Owner account AND an active owner role.
create schema biz;
revoke all on schema biz from public;

create table biz.meta (id boolean primary key default true check (id), rev bigint not null default 0);
insert into biz.meta default values;
-- One row per piece of the records: "orders:2026-10-31", "audit:2026-12-29", "expenses", "products"... A deleted piece keeps its row with body = null so other devices learn about it.
create table biz.parts (key text primary key check (key ~ '^[A-Za-z]{1,30}(:[0-9]{4}-[0-9]{2}-[0-9]{2})?$'), body jsonb, rev bigint not null, updated_at timestamptz not null default now());
create index on biz.parts (rev);
-- Append-only: who saved, when, and what each piece looked like before. No function edits or deletes these rows.
create table biz.saves (id uuid primary key, rev bigint not null unique, at timestamptz not null default now(), actor uuid not null, keys text[] not null);
create table biz.history (rev bigint not null references biz.saves(rev), key text not null, before jsonb, primary key (rev, key));
alter table biz.meta enable row level security; alter table biz.parts enable row level security; alter table biz.saves enable row level security; alter table biz.history enable row level security;

create function biz.no_change() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'The history cannot be changed.'; end $$;
create trigger no_change before update or delete or truncate on biz.saves for each statement execute function biz.no_change();
create trigger no_change before update or delete or truncate on biz.history for each statement execute function biz.no_change();

-- Everything that changed after revision p_since (0 = everything).
create function public.biz_load(p_since bigint default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform costing.guard();
  return jsonb_build_object('rev', (select m.rev from biz.meta m), 'parts', (select coalesce(jsonb_object_agg(p.key, p.body), '{}') from biz.parts p where p.rev > coalesce(p_since, 0) and (p.body is not null or coalesce(p_since, 0) > 0)));
end $$;

-- p_id makes a retry safe: the same save sent twice is stored once. p_base is the revision the device last saw; if another device saved since, nothing is stored.
create function public.biz_save(p_id uuid, p_base bigint, p_parts jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid := costing.guard(); cur bigint; done_ bigint;
begin
  if p_id is null or p_base is null or jsonb_typeof(p_parts) is distinct from 'object' or p_parts = '{}' then raise exception 'Nothing to save.'; end if;
  if pg_column_size(p_parts) > 30000000 then raise exception 'This is too much data for one save.'; end if;
  select m.rev into cur from biz.meta m for update;
  select s.rev into done_ from biz.saves s where s.id = p_id; if found then return jsonb_build_object('ok', true, 'rev', done_); end if;
  if cur <> p_base then return jsonb_build_object('ok', false, 'conflict', true, 'rev', cur); end if;
  cur := cur + 1;
  insert into biz.saves (id, rev, actor, keys) select p_id, cur, who, array_agg(k order by k) from jsonb_object_keys(p_parts) k;
  insert into biz.history (rev, key, before) select cur, p.key, p.body from biz.parts p where p_parts ? p.key and p.body is not null;
  insert into biz.parts (key, body, rev) select e.key, nullif(e.value, 'null'::jsonb), cur from jsonb_each(p_parts) e
    on conflict (key) do update set body = excluded.body, rev = excluded.rev, updated_at = now();
  update biz.meta set rev = cur;
  return jsonb_build_object('ok', true, 'rev', cur);
end $$;

revoke all on function public.biz_load(bigint), public.biz_save(uuid, bigint, jsonb), biz.no_change() from public, anon, authenticated, service_role;
alter function public.biz_load(bigint) set jit = off; alter function public.biz_save(uuid, bigint, jsonb) set jit = off;
grant execute on function public.biz_load(bigint), public.biz_save(uuid, bigint, jsonb) to authenticated;   -- signed-in only; the guard then lets in the owner alone
notify pgrst, 'reload schema';
