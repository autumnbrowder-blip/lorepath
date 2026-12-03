-- PROPOSED Release 2A. Not applied. Not a supabase/migrations file.
-- Do not run against production until the founder approves this release.
-- Staging first: set apply_aggregate_release to true only in the staging batch.
-- This script installs the aggregate. It does not remove anonymous table SELECT
-- and it does not drop ratings_public_read_unresolved.
-- Deploy the application that calls this function before Release 2B.

begin;

set local lock_timeout = '4s';
set local statement_timeout = '15s';

do $migration$
declare
  apply_aggregate_release boolean := false;
  before_count bigint;
  after_count bigint;
  fn text;
begin
  if not apply_aggregate_release then
    raise exception
      'aggregate release refused: set apply_aggregate_release true only for an approved Release 2A batch';
  end if;

  lock table public.ratings in access exclusive mode;
  select count(*) into before_count from public.ratings;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'ratings'
      and column_name = 'romance'
  ) then
    raise exception 'public.ratings.romance is missing; no rows were changed';
  end if;

  if not exists (select 1 from pg_roles where rolname = 'lorepath_rating_agg') then
    create role lorepath_rating_agg nologin;
  end if;

  grant usage on schema public to lorepath_rating_agg;

  revoke all privileges on table public.ratings from lorepath_rating_agg;
  grant select (
    book_id,
    rated_by,
    sexual_content,
    romance,
    lgbt,
    horror,
    ideology,
    pacing
  ) on table public.ratings to lorepath_rating_agg;

  drop policy if exists ratings_select_aggregate_definer on public.ratings;
  create policy ratings_select_aggregate_definer
    on public.ratings
    for select
    to lorepath_rating_agg
    using (true);

  drop function if exists public.rating_public_aggregates(uuid);

  create function public.rating_public_aggregates(target_book_id uuid)
  returns table (
    book_id uuid,
    contributor_count integer,
    result_status text,
    sexual_content numeric,
    romance numeric,
    lgbt numeric,
    horror numeric,
    ideology numeric,
    pacing numeric
  )
  language plpgsql
  stable
  security definer
  set search_path = pg_catalog, pg_temp
  as $function$
  declare
    v_count integer;
    v_sexual_known integer;
    v_romance_known integer;
    v_lgbt_known integer;
    v_horror_known integer;
    v_ideology_known integer;
    v_pacing_known integer;
    v_sexual numeric;
    v_romance numeric;
    v_lgbt numeric;
    v_horror numeric;
    v_ideology numeric;
    v_pacing numeric;
  begin
    if target_book_id is null then
      raise exception 'invalid book id' using errcode = '22023';
    end if;

    -- One book's rows, by the unique (book_id, rated_by) index prefix.
    -- avg() ignores nulls. A mean of zero stays 0. Null is not coerced to 0.
    -- A category with fewer than three non-null values stays null.
    select
      count(distinct rt.rated_by)::integer,
      count(rt.sexual_content)::integer,
      count(rt.romance)::integer,
      count(rt.lgbt)::integer,
      count(rt.horror)::integer,
      count(rt.ideology)::integer,
      count(rt.pacing)::integer,
      round(avg(rt.sexual_content), 1),
      round(avg(rt.romance), 1),
      round(avg(rt.lgbt), 1),
      round(avg(rt.horror), 1),
      round(avg(rt.ideology), 1),
      round(avg(rt.pacing), 1)
      into
        v_count,
        v_sexual_known, v_romance_known, v_lgbt_known,
        v_horror_known, v_ideology_known, v_pacing_known,
        v_sexual, v_romance, v_lgbt, v_horror, v_ideology, v_pacing
    from public.ratings rt
    where rt.book_id = target_book_id;

    v_count := coalesce(v_count, 0);
    book_id := target_book_id;
    contributor_count := v_count;
    sexual_content := null;
    romance := null;
    lgbt := null;
    horror := null;
    ideology := null;
    pacing := null;

    if v_count = 0 then
      result_status := 'empty';
    elsif v_count < 3 then
      result_status := 'suppressed';
    else
      if v_sexual_known >= 3 then sexual_content := v_sexual; end if;
      if v_romance_known >= 3 then romance := v_romance; end if;
      if v_lgbt_known >= 3 then lgbt := v_lgbt; end if;
      if v_horror_known >= 3 then horror := v_horror; end if;
      if v_ideology_known >= 3 then ideology := v_ideology; end if;
      if v_pacing_known >= 3 then pacing := v_pacing; end if;

      if sexual_content is null
         and romance is null
         and lgbt is null
         and horror is null
         and ideology is null
         and pacing is null then
        result_status := 'suppressed';
      else
        result_status := 'ready';
      end if;
    end if;

    return next;
  end;
  $function$;

  alter function public.rating_public_aggregates(uuid)
    owner to lorepath_rating_agg;

  revoke all on function public.rating_public_aggregates(uuid) from public;
  revoke all on function public.rating_public_aggregates(uuid)
    from anon, authenticated, service_role;
  grant execute on function public.rating_public_aggregates(uuid)
    to anon, authenticated;

  comment on function public.rating_public_aggregates(uuid) is
    'Public aggregate for one book. Rounded averages only at 3 or more distinct contributors. No rated_by, no summary, no sums. Three contributors is not anonymity.';

  select pg_get_functiondef('public.rating_public_aggregates(uuid)'::regprocedure)
    into fn;
  if fn ilike '%public.books%' then
    raise exception 'aggregate function references public.books';
  end if;

  if exists (
    select 1
    from pg_roles
    where rolname = 'lorepath_rating_agg'
      and (
        rolcanlogin
        or rolsuper
        or rolbypassrls
        or oid = (
          select relowner from pg_class where oid = 'public.ratings'::regclass
        )
      )
  ) or pg_has_role('anon', 'lorepath_rating_agg', 'member')
    or pg_has_role('anon', 'lorepath_rating_agg', 'set')
    or pg_has_role('authenticated', 'lorepath_rating_agg', 'member')
    or pg_has_role('authenticated', 'lorepath_rating_agg', 'set')
    or pg_has_role('authenticator', 'lorepath_rating_agg', 'member')
    or pg_has_role('authenticator', 'lorepath_rating_agg', 'set') then
    raise exception 'lorepath_rating_agg privileges are too broad';
  end if;

  if not has_schema_privilege('lorepath_rating_agg', 'public', 'usage') then
    raise exception 'lorepath_rating_agg lacks usage on schema public';
  end if;

  if not has_column_privilege(
       'lorepath_rating_agg', 'public.ratings'::regclass,
       'rated_by'::name, 'select'
     )
     or has_column_privilege(
       'lorepath_rating_agg', 'public.ratings'::regclass,
       'summary'::name, 'select'
     )
     or has_table_privilege('lorepath_rating_agg', 'public.ratings', 'insert')
     or has_table_privilege('lorepath_rating_agg', 'public.ratings', 'update')
     or has_table_privilege('lorepath_rating_agg', 'public.ratings', 'delete') then
    raise exception 'aggregate role column privileges are wrong';
  end if;

  if exists (
    select 1
    from pg_proc p
    cross join lateral aclexplode(p.proacl) as x
    where p.oid = 'public.rating_public_aggregates(uuid)'::regprocedure
      and x.grantee = 0
      and x.privilege_type = 'EXECUTE'
  ) or not has_function_privilege(
       'anon', 'public.rating_public_aggregates(uuid)', 'execute'
     )
    or not has_function_privilege(
       'authenticated', 'public.rating_public_aggregates(uuid)', 'execute'
     ) then
    raise exception 'aggregate execute grants are wrong';
  end if;

  if pg_get_function_result(
       'public.rating_public_aggregates(uuid)'::regprocedure
     ) ilike '%rated_by%'
     or pg_get_function_result(
       'public.rating_public_aggregates(uuid)'::regprocedure
     ) ilike '%summary%' then
    raise exception 'aggregate return type exposes a private column';
  end if;

  if not exists (
    select 1
    from pg_proc p
    join pg_roles r on r.oid = p.proowner
    where p.oid = 'public.rating_public_aggregates(uuid)'::regprocedure
      and p.prosecdef
      and r.rolname = 'lorepath_rating_agg'
      and 'search_path=pg_catalog, pg_temp' = any (p.proconfig)
  ) then
    raise exception 'aggregate owner or search_path is wrong';
  end if;

  select count(*) into after_count from public.ratings;
  if before_count is distinct from after_count then
    raise exception
      'public.ratings count changed from % to %', before_count, after_count;
  end if;

  raise notice
    'Release 2A installed rating_public_aggregates. % rating rows preserved. Public row reads remain until Release 2B.',
    before_count;
end
$migration$;

commit;
