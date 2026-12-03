-- RECORD OF APPLIED PRODUCTION MIGRATION
-- Name: ratings_write_containment
-- Version: 20261203220944
-- Applied to LorePath production after founder approval.
-- Do not execute this file again. A second run recreates
-- ratings_public_read_unresolved and would undo a later read closure.
-- The SQL below is the exact batch that was executed.

-- LorePath Script 1: write containment for public.ratings.
-- Apply only after founder approval, as this single batch.
-- Does not insert, update, or delete rating rows.
-- Does not read or lock public.books.
-- The SELECT policy created here is an unresolved privacy exposure.

begin;

set local lock_timeout = '4s';
set local statement_timeout = '15s';

do $migration$
declare
  before_count bigint;
  after_count bigint;
  leaked_column text;
  public_write text;
  parent_roles text;
  extra_view text;
  extra_trigger text;
  extra_definer text;
  select_ok boolean;
  write_ok boolean;
begin
  lock table public.ratings in access exclusive mode;

  select count(*) into before_count from public.ratings;

  -- Direct privileges first. REVOKE FROM PUBLIC must not remove these.
  grant select, insert, update, delete on table public.ratings to authenticated;

  revoke insert, update, delete, truncate, trigger, references
    on table public.ratings from public cascade;
  revoke insert, update, delete, truncate, trigger, references
    on table public.ratings from anon cascade;
  revoke truncate on table public.ratings from authenticated cascade;

  -- Table REVOKE also removes matching column privileges. Clear any
  -- column INSERT or UPDATE that is still recorded for anon or PUBLIC.
  declare
    rec record;
  begin
    for rec in
      select a.attname, x.privilege_type, x.grantee
      from pg_attribute a
      cross join lateral aclexplode(a.attacl) as x
      where a.attrelid = 'public.ratings'::regclass
        and a.attnum > 0
        and not a.attisdropped
        and a.attacl is not null
        and x.privilege_type in ('INSERT', 'UPDATE')
        and (
          x.grantee = 0
          or x.grantee = (select oid from pg_roles where rolname = 'anon')
        )
    loop
      if rec.privilege_type not in ('INSERT', 'UPDATE') then
        continue;
      end if;
      if rec.grantee = 0 then
        execute format(
          'revoke %s (%I) on table public.ratings from public cascade',
          rec.privilege_type,
          rec.attname
        );
      else
        execute format(
          'revoke %s (%I) on table public.ratings from anon cascade',
          rec.privilege_type,
          rec.attname
        );
      end if;
    end loop;
  end;

  alter table public.ratings enable row level security;

  declare
    pol record;
  begin
    for pol in
      select policyname
      from pg_policies
      where schemaname = 'public'
        and tablename = 'ratings'
    loop
      execute format('drop policy %I on public.ratings', pol.policyname);
    end loop;
  end;

  -- UNRESOLVED PRIVACY EXPOSURE:
  -- anon and authenticated can still read every ratings row,
  -- including rated_by, summary, and individual scores.
  create policy ratings_public_read_unresolved
    on public.ratings
    for select
    to anon, authenticated
    using (true);

  comment on policy ratings_public_read_unresolved on public.ratings is
    'UNRESOLVED PRIVACY EXPOSURE. Anonymous and signed-in clients can read every ratings row, including rated_by and summary. Write containment only.';

  create policy ratings_insert_own
    on public.ratings
    for insert
    to authenticated
    with check (auth.uid() = rated_by);

  create policy ratings_update_own
    on public.ratings
    for update
    to authenticated
    using (auth.uid() = rated_by)
    with check (auth.uid() = rated_by);

  create policy ratings_delete_own
    on public.ratings
    for delete
    to authenticated
    using (auth.uid() = rated_by);

  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ratings'
  ) then
    alter publication supabase_realtime drop table public.ratings;
  end if;

  select string_agg(format('%I.%I', n.nspname, c.relname), ', ')
    into extra_view
  from pg_depend d
  join pg_rewrite rw on rw.oid = d.objid
  join pg_class c on c.oid = rw.ev_class
  join pg_namespace n on n.oid = c.relnamespace
  where d.refobjid = 'public.ratings'::regclass
    and c.relkind in ('v', 'm')
    and c.oid <> 'public.ratings'::regclass;

  if extra_view is not null then
    raise exception
      'a view still depends on public.ratings: %', extra_view;
  end if;

  select string_agg(format('%I calls %I', tg.tgname, p.proname), ', ')
    into extra_trigger
  from pg_trigger tg
  join pg_proc p on p.oid = tg.tgfoid
  where tg.tgrelid = 'public.ratings'::regclass
    and not tg.tgisinternal
    and p.proname is distinct from 'set_updated_at';

  if extra_trigger is not null then
    raise exception
      'unexpected trigger on public.ratings: %', extra_trigger;
  end if;

  select string_agg(format('%I.%I', n.nspname, p.proname), ', ')
    into extra_definer
  from pg_depend d
  join pg_proc p on p.oid = d.objid and d.classid = 'pg_proc'::regclass
  join pg_namespace n on n.oid = p.pronamespace
  where d.refobjid = 'public.ratings'::regclass
    and p.prosecdef
    and has_function_privilege('anon', p.oid, 'execute');

  if extra_definer is not null then
    raise exception
      'anon can execute a security-definer function that depends on public.ratings: %',
      extra_definer;
  end if;

  if has_table_privilege('anon', 'public.ratings', 'insert')
     or has_table_privilege('anon', 'public.ratings', 'update')
     or has_table_privilege('anon', 'public.ratings', 'delete')
     or has_table_privilege('anon', 'public.ratings', 'truncate') then
    select string_agg(distinct parent.rolname, ', ')
      into parent_roles
    from pg_auth_members m
    join pg_roles member on member.oid = m.member
    join pg_roles parent on parent.oid = m.roleid
    where member.rolname = 'anon'
      and (
        has_table_privilege(parent.oid, 'public.ratings'::regclass, 'insert')
        or has_table_privilege(parent.oid, 'public.ratings'::regclass, 'update')
        or has_table_privilege(parent.oid, 'public.ratings'::regclass, 'delete')
        or has_table_privilege(parent.oid, 'public.ratings'::regclass, 'truncate')
      );
    raise exception
      'anon still has an effective write privilege on public.ratings; parent roles: %',
      coalesce(parent_roles, 'none');
  end if;

  if not has_table_privilege('anon', 'public.ratings', 'select')
     or not has_column_privilege(
       'anon', 'public.ratings'::regclass, 'rated_by'::name, 'select'
     )
     or not has_column_privilege(
       'anon', 'public.ratings'::regclass, 'summary'::name, 'select'
     ) then
    raise exception
      'anon lost select; Script 1 must not change the current read path';
  end if;

  select a.attname
    into leaked_column
  from pg_attribute a
  where a.attrelid = 'public.ratings'::regclass
    and a.attnum > 0
    and not a.attisdropped
    and (
      has_column_privilege('anon', a.attrelid, a.attnum, 'insert')
      or has_column_privilege('anon', a.attrelid, a.attnum, 'update')
    )
  limit 1;

  if leaked_column is not null then
    raise exception
      'anon can still insert or update ratings.%', leaked_column;
  end if;

  select string_agg(x.privilege_type, ', ' order by x.privilege_type)
    into public_write
  from pg_class c
  cross join lateral aclexplode(c.relacl) as x
  where c.oid = 'public.ratings'::regclass
    and x.grantee = 0
    and x.privilege_type in (
      'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES'
    );

  if public_write is not null then
    raise exception
      'PUBLIC still has write-related privileges on public.ratings: %',
      public_write;
  end if;

  if exists (
    select 1
    from pg_attribute a
    cross join lateral aclexplode(a.attacl) as x
    where a.attrelid = 'public.ratings'::regclass
      and a.attacl is not null
      and x.grantee = 0
      and x.privilege_type in ('INSERT', 'UPDATE')
  ) then
    raise exception 'PUBLIC still has column insert or update on public.ratings';
  end if;

  if has_table_privilege('authenticated', 'public.ratings', 'truncate')
     or not has_table_privilege('authenticated', 'public.ratings', 'select')
     or not has_table_privilege('authenticated', 'public.ratings', 'insert')
     or not has_table_privilege('authenticated', 'public.ratings', 'update')
     or not has_table_privilege('authenticated', 'public.ratings', 'delete') then
    raise exception 'authenticated privileges are wrong';
  end if;

  if not has_column_privilege(
       'authenticated', 'public.ratings'::regclass, 'rated_by'::name, 'select'
     ) then
    raise exception
      'authenticated can no longer filter its own rated_by';
  end if;

  if not has_table_privilege('service_role', 'public.ratings', 'select')
     or not has_table_privilege('service_role', 'public.ratings', 'insert')
     or not has_table_privilege('service_role', 'public.ratings', 'update')
     or not has_table_privilege('service_role', 'public.ratings', 'delete')
     or not exists (
       select 1
       from pg_roles
       where rolname = 'service_role'
         and rolbypassrls
     ) then
    raise exception 'service_role lost ratings access or RLS bypass';
  end if;

  if not exists (
    select 1
    from pg_class
    where oid = 'public.ratings'::regclass
      and relrowsecurity
      and not relforcerowsecurity
  ) then
    raise exception 'ratings RLS must be enabled and not forced';
  end if;

  select exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'ratings'
      and policyname = 'ratings_public_read_unresolved'
      and permissive = 'PERMISSIVE'
      and cmd = 'SELECT'
      and qual = 'true'
      and roles @> array['anon', 'authenticated']::name[]
      and cardinality(roles) = 2
  ) into select_ok;

  select count(*) = 3
    into write_ok
  from pg_policies
  where schemaname = 'public'
    and tablename = 'ratings'
    and permissive = 'PERMISSIVE'
    and cmd in ('INSERT', 'UPDATE', 'DELETE')
    and roles = array['authenticated']::name[]
    and not (roles && array['anon']::name[])
    and (
      (
        cmd = 'INSERT'
        and qual is null
        and with_check = '(auth.uid() = rated_by)'
      )
      or (
        cmd = 'UPDATE'
        and qual = '(auth.uid() = rated_by)'
        and with_check = '(auth.uid() = rated_by)'
      )
      or (
        cmd = 'DELETE'
        and qual = '(auth.uid() = rated_by)'
        and with_check is null
      )
    );

  if not select_ok or not write_ok or (
    select count(*)
    from pg_policies
    where schemaname = 'public'
      and tablename = 'ratings'
  ) <> 4 then
    raise exception 'ratings policies do not match the containment contract';
  end if;

  select count(*) into after_count from public.ratings;
  if before_count is distinct from after_count then
    raise exception
      'public.ratings count changed from % to %',
      before_count, after_count;
  end if;

  raise notice
    'Script 1 preserved % public.ratings rows. UNRESOLVED PRIVACY EXPOSURE: anon and authenticated can still select every ratings row, including rated_by and summary.',
    before_count;
end
$migration$;

commit;
