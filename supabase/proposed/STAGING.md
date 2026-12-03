# Rating aggregate staging

Production is unchanged. Script 1 (`20261203220944`) is already applied there and must not be run again. Release 2A and Release 2B stay in this folder, outside `supabase/migrations`, with their gates set to false. A batch that is not edited for an approved staging session aborts before it changes privileges.

Do not run `supabase/schema.sql` or the July 2026 rating repair files against production or to build this staging database. Those July files delete rating rows or restore anonymous writes.

## What was reviewed and left in place

The public function is the only entry point. It is `SECURITY DEFINER`, owned by `lorepath_rating_agg`, and its `search_path` is `pg_catalog, pg_temp`. The role cannot log in, is not superuser, does not bypass row security, and is not granted to `anon`, `authenticated`, or `authenticator`. It can select only `book_id`, `rated_by`, and the six scores. `rated_by` is used to count distinct contributors and is not a return column. `summary` is not granted.

A private schema for the function body would hide that SQL from the exposed `public` schema. It would not reduce what `anon` can call, because the public function would still be the supported entry point and would still need to be security definer. That move would also add schema `USAGE`, ownership, and PostgREST schema configuration. It is not part of this release.

`lorepath_rating_agg` is granted `USAGE` on schema `public`. The migration runner must be able to transfer function ownership to that role. On Supabase that is the SQL editor role. The script rolls back if the owner or `search_path` is wrong.

## Historical romance zeros

`romance` was added as `smallint not null default 0`. Stored zeros cannot be separated into "missing" and "intentional none." This release does not update those rows. `avg()` ignores nulls. A category is published only when at least three values are non-null. A computed mean of 0 stays 0. The staging table used by `scripts/rating-aggregate-staging.mjs` allows nulls so the under-three rule can be observed. Production romance rows are not null.

Three contributors is a publication threshold, not anonymity. Rounded 0–5 averages can often be reversed. A reader's own marks still count toward the three and remain inside the public average. Excluding that reader from their Match Score is a later release.

## Application rules

- `empty` is a completed lookup with no catalog row, or an aggregate with zero contributors.
- A blank id, a lookup error, a timeout, or a missing function is `unavailable`. It must not be shown as "Be the first."
- `suppressed` means fewer than three distinct contributors, or three contributors with every category withheld. Averages stay null.
- `partial` means at least one category is withheld. The known bars can render. `matchScoreAverages` returns null, so `calculateMatchScore` is not called.
- `ready` means all six rounded averages are finite, including a real 0.
- After a save, community numbers come from `rating_public_aggregates`. The saver's row is not copied in as the average.

## Local validation

No Supabase CLI, Docker, or paid branch is required. From the repository root:

```bash
npx tsx --test lib/community-ratings.test.ts
node scripts/rating-aggregate-staging.mjs
```

The staging script builds a throwaway database, applies the recorded Script 1 batch, seeds synthetic books and ratings, runs Release 2A, checks privileges and the contributor cases, checks own-row and cross-account writes, runs Release 2B, and checks that anonymous row reads fail while the aggregate still answers. It does not copy production reader rows.

Authenticated library pages, onboarding, and browser sessions still need a real Supabase Auth project before production. Do not perform those writes against production.

## Production order, after a later approval

1. Staging 2A, then deploy the application that calls the function.
2. Staging 2B only after that deploy is the live server.
3. Production in one window: 2A, the same application, a page and save check that does not print `rated_by`, then 2B.
4. If the application fails before 2B, fix or roll back the application. Do not restore anonymous writes and do not disable row security.
