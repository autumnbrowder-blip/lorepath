-- PROPOSED Release 2B. Not applied. Not a supabase/migrations file.
-- Do not run until Release 2A is committed on that database and the live
-- application calls rating_public_aggregates for every community read.
-- The save path must no longer select community rows with the user JWT.
-- Staging must pass that check before production.

begin;

set local lock_timeout = '4s';
set local statement_timeout = '15s';

do $migration$
declare
  rpc_build_is_live boolean := false;
  before_count bigint;
  after_count bigint;
  leaked_column text;
  rec record;
begin
  if not rpc_build_is_live then
    raise exception
      'read closure refused: set rpc_build_is_live true only when that deploy is live';
  end if;

  lock table public.ratings in access exclusive mode;
  select count(*) into before_count from public.ratings;

  grant select, insert, update, delete on table public.ratings to authenticated;

  drop policy if exists ratings_select_own on public.ratings;
  create policy ratings_select_own
    on public.ratings
    for select
    to authenticated
    using (auth.uid() = rated_by);

  drop policy if exists ratings_public_read_unresolved on public.ratings;

  revoke select on table public.ratings from anon cascade;
  revoke select on table public.ratings from public cascade;

  for rec in
    select a.attname, x.grantee
    from pg_attribute a
    cross join lateral aclexplode(a.attacl) as x
    where a.attrelid = 'public.ratings'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and a.attacl is not null
      and x.privilege_type = 'SELECT'
      and (
        x.grantee = 0
        or x.grantee = (select oid from pg_roles where rolname = 'anon')
      )
  loop
    if rec.grantee = 0 then
      execute format(
        'revoke select (%I) on table public.ratings from public cascade',
        rec.attname
      );
    else
      execute format(
        'revoke select (%I) on table public.ratings from anon cascade',
        rec.attname
      );
    end if;
  end loop;

  if has_table_privilege('anon', 'public.ratings', 'select')
     or has_table_privilege('anon', 'public.ratings', 'insert')
     or has_table_privilege('anon', 'public.ratings', 'update')
     or has_table_privilege('anon', 'public.ratings', 'delete')
     or has_table_privilege('anon', 'public.ratings', 'truncate') then
    raise exception 'anon still has an effective ratings privilege';
  end if;

  select a.attname
    into leaked_column
  from pg_attribute a
  where a.attrelid = 'public.ratings'::regclass
    and a.attnum > 0
    and not a.attisdropped
    and has_column_privilege('anon', a.attrelid, a.attnum, 'select')
  limit 1;

  if leaked_column is not null then
    raise exception 'anon can still select ratings.%', leaked_column;
  end if;

  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(c.relacl) as x
    where c.oid = 'public.ratings'::regclass
      and x.grantee = 0
      and x.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
  ) then
    raise exception 'PUBLIC still has a ratings table privilege';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'ratings'
      and policyname = 'ratings_public_read_unresolved'
  ) then
    raise exception 'temporary public read policy still exists';
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'ratings'
      and policyname = 'ratings_select_own'
      and cmd = 'SELECT'
      and roles = array['authenticated']::name[]
      and qual = '(auth.uid() = rated_by)'
  ) then
    raise exception 'own-row select policy is missing';
  end if;

  if not has_column_privilege(
       'lorepath_rating_agg', 'public.ratings'::regclass,
       'sexual_content'::name, 'select'
     )
     or not has_column_privilege(
       'lorepath_rating_agg', 'public.ratings'::regclass,
       'rated_by'::name, 'select'
     )
     or not has_function_privilege(
       'anon', 'public.rating_public_aggregates(uuid)', 'execute'
     )
     or not has_table_privilege('authenticated', 'public.ratings', 'select')
     or not has_table_privilege('authenticated', 'public.ratings', 'insert')
     or not has_table_privilege('authenticated', 'public.ratings', 'update')
     or not has_table_privilege('authenticated', 'public.ratings', 'delete')
     or has_table_privilege('authenticated', 'public.ratings', 'truncate')
     or not has_table_privilege('service_role', 'public.ratings', 'select') then
    raise exception 'read closure removed a privilege the aggregate, save, or service role needs';
  end if;

  select count(*) into after_count from public.ratings;
  if before_count is distinct from after_count then
    raise exception
      'public.ratings count changed from % to %', before_count, after_count;
  end if;

  raise notice
    'Release 2B removed public rating row reads. % rating rows preserved.',
    before_count;
end
$migration$;

commit;
