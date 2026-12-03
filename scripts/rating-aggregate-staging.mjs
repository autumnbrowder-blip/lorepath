/**
 * Local synthetic staging for Release 2A and 2B.
 * Uses an in-process Postgres build. It does not contact Supabase,
 * does not read production, and does not run the July rating repair files.
 *
 * The proposed SQL files stay gated false on disk. This process flips the
 * gates only in memory.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = resolve(import.meta.dirname, "..");
const script1 = readFileSync(
  resolve(root, "supabase/migrations/20261203220944_ratings_write_containment.sql"),
  "utf8"
);
const release2a = readFileSync(
  resolve(root, "supabase/proposed/20261204_rating_public_aggregates.sql"),
  "utf8"
).replace(
  "apply_aggregate_release boolean := false",
  "apply_aggregate_release boolean := true"
);
const release2b = readFileSync(
  resolve(root, "supabase/proposed/20261204_ratings_close_public_read.sql"),
  "utf8"
).replace(
  "rpc_build_is_live boolean := false",
  "rpc_build_is_live boolean := true"
);

const books = {
  empty: "00000000-0000-4000-8000-000000000010",
  one: "00000000-0000-4000-8000-000000000011",
  two: "00000000-0000-4000-8000-000000000012",
  three: "00000000-0000-4000-8000-000000000013",
  partial: "00000000-0000-4000-8000-000000000014",
  four: "00000000-0000-4000-8000-000000000015",
};
const readers = [
  "00000000-0000-4000-8000-0000000000a1",
  "00000000-0000-4000-8000-0000000000a2",
  "00000000-0000-4000-8000-0000000000a3",
  "00000000-0000-4000-8000-0000000000a4",
];

function fail(message) {
  console.error("FAIL", message);
  process.exitCode = 1;
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function stripRecordBanner(sql) {
  return sql.replace(/^--[^\n]*\n/gm, "");
}

const db = new PGlite();

await db.exec(`
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid
  language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role nologin bypassrls;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticator') then
      create role authenticator nologin;
    end if;
  end $$;

  create table public.books (
    id uuid primary key,
    slug text unique,
    isbn text unique
  );

  create table public.ratings (
    id uuid primary key,
    book_id uuid not null references public.books (id),
    rated_by uuid not null,
    sexual_content smallint,
    romance smallint,
    lgbt smallint,
    horror smallint,
    ideology smallint,
    pacing smallint,
    summary text,
    unique (book_id, rated_by)
  );

  -- Match the grants Script 1 narrows. A new table grants nothing to anon.
  grant select, insert, update, delete, truncate on table public.ratings to anon;
  grant select, insert, update, delete, truncate on table public.ratings to authenticated;
  grant select, insert, update, delete, truncate on table public.ratings to service_role;
`);

function splitSql(sql) {
  const statements = [];
  let current = "";
  let dollar = null;
  let i = 0;
  while (i < sql.length) {
    if (!dollar && sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end + 1;
      continue;
    }
    if (sql[i] === "$") {
      const match = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i));
      if (match) {
        const tag = match[0];
        if (!dollar) dollar = tag;
        else if (dollar === tag) dollar = null;
        current += tag;
        i += tag.length;
        continue;
      }
    }
    if (!dollar && sql[i] === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      i += 1;
      continue;
    }
    current += sql[i];
    i += 1;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function execFile(sql, label) {
  const statements = splitSql(sql);
  for (const [index, statement] of statements.entries()) {
    try {
      await db.exec(statement);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(label, `statement ${index + 1}/${statements.length}`, message.split("\n")[0].slice(0, 500));
      console.error(statement.slice(0, 240).replace(/\s+/g, " "));
      await db.close();
      process.exitCode = 1;
      throw new Error(`${label} failed`);
    }
  }
}

await execFile(stripRecordBanner(script1), "Script 1");

const beforeRows = await db.query("select count(*)::int as count from public.ratings");
assert(beforeRows.rows[0].count === 0, "bootstrap must start with no rating rows");

await db.exec(`
  insert into public.books (id, slug, isbn) values
    ('${books.empty}', 'synthetic-empty', '9780000000010'),
    ('${books.one}', 'synthetic-one', '9780000000011'),
    ('${books.two}', 'synthetic-two', '9780000000012'),
    ('${books.three}', 'synthetic-three', '9780000000013'),
    ('${books.partial}', 'synthetic-partial', '9780000000014'),
    ('${books.four}', 'synthetic-four', '9780000000015');
`);

function ratingInsert(bookId, reader, scores, summary = "synthetic") {
  const cols = ["sexual_content", "romance", "lgbt", "horror", "ideology", "pacing"];
  const values = cols
    .map((key) => (scores[key] === undefined || scores[key] === null ? "null" : String(scores[key])))
    .join(", ");
  const id = crypto.randomUUID();
  return `insert into public.ratings (
    id, book_id, rated_by, sexual_content, romance, lgbt, horror, ideology, pacing, summary
  ) values (
    '${id}', '${bookId}', '${reader}', ${values}, '${summary}'
  );`;
}

const base = {
  sexual_content: 2,
  romance: 2,
  lgbt: 2,
  horror: 2,
  ideology: 2,
  pacing: 2,
};
await db.exec(`
  ${ratingInsert(books.one, readers[0], base)}
  ${ratingInsert(books.two, readers[0], base)}
  ${ratingInsert(books.two, readers[1], { ...base, pacing: 4 })}
  ${ratingInsert(books.three, readers[0], { ...base, sexual_content: 0, pacing: 1 })}
  ${ratingInsert(books.three, readers[1], { ...base, sexual_content: 0, pacing: 1 })}
  ${ratingInsert(books.three, readers[2], { ...base, sexual_content: 0, pacing: 2 })}
  ${ratingInsert(books.partial, readers[0], { ...base, horror: null })}
  ${ratingInsert(books.partial, readers[1], { ...base, horror: 4 })}
  ${ratingInsert(books.partial, readers[2], { ...base, horror: 4 })}
  ${ratingInsert(books.four, readers[0], { ...base, romance: 1 })}
  ${ratingInsert(books.four, readers[1], { ...base, romance: 1 })}
  ${ratingInsert(books.four, readers[2], { ...base, romance: 2 })}
  ${ratingInsert(books.four, readers[3], { ...base, romance: 2 })}
`);

const seeded = await db.query("select count(*)::int as count from public.ratings");
assert(seeded.rows[0].count === 13, "synthetic seed count drifted");

async function expectDenied(sql, label) {
  try {
    await db.exec(sql);
    fail(`${label} was allowed`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    assert(/permission denied|42501/i.test(message), `${label} failed unexpectedly: ${message}`);
  } finally {
    try {
      await db.exec("rollback");
    } catch {
      // No open transaction.
    }
  }
}

await expectDenied(
  `begin;
   set local role anon;
   insert into public.ratings (id, book_id, rated_by, sexual_content)
   values ('00000000-0000-4000-8000-0000000000ff', '${books.empty}', '${readers[0]}', 1);
   commit;`,
  "anonymous insert after Script 1"
);

await execFile(release2a, "Release 2A");

const role = await db.query(`
  select rolcanlogin, rolsuper, rolbypassrls
  from pg_roles
  where rolname = 'lorepath_rating_agg'
`);
assert(role.rows.length === 1, "aggregate role missing");
assert(role.rows[0].rolcanlogin === false, "aggregate role can log in");
assert(role.rows[0].rolsuper === false, "aggregate role is superuser");
assert(role.rows[0].rolbypassrls === false, "aggregate role bypasses row security");

const membership = await db.query(`
  select
    pg_has_role('anon', 'lorepath_rating_agg', 'member') as anon_member,
    pg_has_role('anon', 'lorepath_rating_agg', 'set') as anon_set,
    pg_has_role('authenticated', 'lorepath_rating_agg', 'member') as auth_member,
    pg_has_role('authenticated', 'lorepath_rating_agg', 'set') as auth_set,
    has_schema_privilege('lorepath_rating_agg', 'public', 'usage') as schema_usage,
    has_function_privilege('anon', 'public.rating_public_aggregates(uuid)', 'execute') as anon_exec,
    has_column_privilege('lorepath_rating_agg', 'public.ratings'::regclass, 'summary'::name, 'select') as summary_select
`);
const access = membership.rows[0];
assert(access.anon_member === false && access.anon_set === false, "anon can assume the aggregate role");
assert(access.auth_member === false && access.auth_set === false, "authenticated can assume the aggregate role");
assert(access.schema_usage === true, "aggregate role lacks schema usage");
assert(access.anon_exec === true, "anon lacks explicit execute");
assert(access.summary_select === false, "aggregate role can read summary");

const fn = await db.query(`
  select p.prosecdef,
         r.rolname as owner,
         p.proconfig::text as config,
         pg_get_function_result(p.oid) as result
  from pg_proc p
  join pg_roles r on r.oid = p.proowner
  where p.oid = 'public.rating_public_aggregates(uuid)'::regprocedure
`);
assert(fn.rows[0].prosecdef === true, "function is not security definer");
assert(fn.rows[0].owner === "lorepath_rating_agg", "function owner is wrong");
assert(
  String(fn.rows[0].config).includes("search_path=pg_catalog, pg_temp"),
  `search_path config was ${fn.rows[0].config}`
);
assert(!/rated_by|summary/i.test(fn.rows[0].result), "return type exposes a private column");

async function aggregate(bookId) {
  const result = await db.query(
    "select * from public.rating_public_aggregates($1::uuid)",
    [bookId]
  );
  return result.rows[0];
}

const empty = await aggregate(books.empty);
assert(empty.result_status === "empty" && empty.contributor_count === 0, "zero contributors");
assert(empty.sexual_content === null && empty.romance === null, "empty book returned averages");

const one = await aggregate(books.one);
assert(one.result_status === "suppressed" && one.contributor_count === 1, "one contributor");
assert(one.pacing === null, "one contributor returned an average");

const two = await aggregate(books.two);
assert(two.result_status === "suppressed" && two.contributor_count === 2, "two contributors");
assert(two.pacing === null, "two contributors returned an average");

const three = await aggregate(books.three);
assert(three.result_status === "ready" && three.contributor_count === 3, "three contributors");
assert(Number(three.sexual_content) === 0, "genuine zero average was dropped");
assert(Number(three.pacing) === 1.3, `pacing average was ${three.pacing}`);

const partial = await aggregate(books.partial);
assert(partial.result_status === "ready", "partial book was not ready at the database");
assert(partial.horror === null, "a category with fewer than three values was published");
assert(Number(partial.romance) === 2, "present category was withheld");

const four = await aggregate(books.four);
assert(four.result_status === "ready" && four.contributor_count === 4, "four contributors");
assert(Number(four.romance) === 1.5, `romance average was ${four.romance}`);
assert(!Object.prototype.hasOwnProperty.call(four, "rated_by"), "row exposed rated_by");
assert(!Object.prototype.hasOwnProperty.call(four, "summary"), "row exposed summary");

try {
  await aggregate(null);
  fail("null book id was accepted");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  assert(/invalid book id|22023/i.test(message), message);
}

const unknown = await aggregate("00000000-0000-4000-8000-000000000099");
assert(unknown.result_status === "empty", "unknown book id was not an empty aggregate");

await db.exec(`
  begin;
  set local role authenticated;
  select set_config('request.jwt.claim.sub', '${readers[0]}', true);
  update public.ratings
    set pacing = 5
    where rated_by = '${readers[1]}';
  commit;
`);
const untouched = await db.query(
  "select pacing from public.ratings where book_id = $1 and rated_by = $2",
  [books.two, readers[1]]
);
assert(untouched.rows[0].pacing === 4, "cross-account update changed another reader");

await db.exec(`
  begin;
  set local role authenticated;
  select set_config('request.jwt.claim.sub', '${readers[0]}', true);
  update public.ratings
    set pacing = 5
    where book_id = '${books.one}' and rated_by = '${readers[0]}';
  commit;
`);
const own = await db.query(
  "select pacing from public.ratings where book_id = $1 and rated_by = $2",
  [books.one, readers[0]]
);
assert(own.rows[0].pacing === 5, "owner could not edit their own rating");

await db.exec(`
  begin;
  set local role authenticated;
  select set_config('request.jwt.claim.sub', '${readers[0]}', true);
  delete from public.ratings where rated_by = '${readers[1]}';
  commit;
`);
const otherStill = await db.query(
  "select count(*)::int as count from public.ratings where rated_by = $1",
  [readers[1]]
);
assert(otherStill.rows[0].count === 4, "cross-account delete removed another reader");

await db.exec(`
  begin;
  set local role authenticated;
  select set_config('request.jwt.claim.sub', '${readers[0]}', true);
  delete from public.ratings
    where book_id = '${books.one}' and rated_by = '${readers[0]}';
  commit;
`);
const ownDeleted = await db.query(
  "select count(*)::int as count from public.ratings where book_id = $1",
  [books.one]
);
assert(ownDeleted.rows[0].count === 0, "owner could not delete their own rating");

await execFile(release2b, "Release 2B");

await expectDenied(
  `begin;
   set local role anon;
   select rated_by from public.ratings;
   commit;`,
  "anonymous row read after Release 2B"
);

await db.exec(`
  create table public.staging_probe (label text primary key, seen integer);
  grant select, insert on table public.staging_probe to authenticated;
`);
await db.exec(`
  begin;
  set local role authenticated;
  select set_config('request.jwt.claim.sub', '${readers[0]}', true);
  insert into public.staging_probe (label, seen)
  values ('own-read', (select count(*)::int from public.ratings));
  commit;
`);
const ownVisible = await db.query(
  "select seen from public.staging_probe where label = 'own-read'"
);
assert(ownVisible.rows[0].seen === 4, `authenticated reader saw ${ownVisible.rows[0]?.seen} rows`);

const stillThere = await aggregate(books.three);
assert(stillThere.result_status === "ready" && Number(stillThere.sexual_content) === 0, "aggregate broke after read closure");

const after = await db.query("select count(*)::int as count from public.ratings");
assert(after.rows[0].count === 12, "staging changed the synthetic rating count");

const onDisk = readFileSync(
  resolve(root, "supabase/proposed/20261204_rating_public_aggregates.sql"),
  "utf8"
);
assert(onDisk.includes("apply_aggregate_release boolean := false"), "staging flipped the on-disk 2A gate");

console.log("PASS local synthetic Release 2A and 2B checks");
await db.close();
