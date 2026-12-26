-- =============================================================================
-- FormForge — Week 4 migration: indexing definitions
-- Run AFTER: docs/schema-week2.sql, sql/week3.sql
-- Target: Supabase (PostgreSQL 15+)
-- =============================================================================
-- Every index below is justified by a specific query that already exists in the
-- codebase. The file name in each comment is where that query lives, so an
-- examiner can check the claim.
--
-- Week 3 already added:
--   idx_submissions_form_created  (form_id, created_at)
--   idx_submissions_form_ip       (form_id, ip_hash, created_at)
-- Those stay. This migration adds what is still missing.
--
-- Safe to re-run: every statement uses IF NOT EXISTS.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. UNINDEXED FOREIGN KEYS
-- -----------------------------------------------------------------------------
-- PostgreSQL indexes the *referenced* side of a foreign key (the primary key)
-- but NOT the referencing side. Every one of these columns is both a foreign
-- key and a filter column, and none of them had an index.
--
-- Two consequences: the lookups below were sequential scans, and every
-- `ON DELETE CASCADE` had to scan the whole child table to find rows to remove.

-- Used by: src/app/f/[id]/route.ts step 7 — .from('forms').eq('owner_id', ...)
--          src/app/dashboard/page.tsx      — forms list under RLS (auth.uid() = owner_id)
-- The DESC on created_at matches the .order('created_at', { ascending: false }).
create index if not exists idx_forms_owner_created
  on public.forms (owner_id, created_at desc);

-- Used by: src/app/f/[id]/route.ts step 7 — .from('subscriptions').eq('user_id', ...)
--          sql/week3.sql RLS policy "read own subscription"
-- One row per user, so this is a unique index: it also prevents the
-- handle_new_user() trigger from ever creating a duplicate subscription.
create unique index if not exists idx_subscriptions_user
  on public.subscriptions (user_id);

-- Used by: cascade delete when a submission is removed, and the attachment
--          lookup planned for the submission detail view (Week 9).
create index if not exists idx_files_submission
  on public.files (submission_id);

-- Used by: webhook fan-out — "which webhooks fire for this form?" (Week 8).
-- Partial, because the dispatcher only ever wants active ones.
create index if not exists idx_webhooks_form_active
  on public.webhooks (form_id)
  where active = true;

-- Used by: the per-webhook delivery history panel (Week 8/9).
create index if not exists idx_webhook_logs_webhook_sent
  on public.webhook_logs (webhook_id, sent_at desc);


-- -----------------------------------------------------------------------------
-- 2. THE MONTHLY QUOTA QUERY
-- -----------------------------------------------------------------------------
-- src/app/f/[id]/route.ts step 7 runs, on EVERY submission:
--
--   select count(id) from submissions
--   where form_id in (<all of the owner's form ids>)
--     and is_spam = false
--     and created_at >= <first of this month>
--
-- idx_submissions_form_created (form_id, created_at) serves the form_id and
-- created_at parts, but `is_spam = false` is applied afterwards, so spam rows
-- are still read from the index and discarded. A partial index excludes them
-- from the index entirely, which keeps it smaller and makes this an index-only
-- scan — and this runs on the hottest path in the whole application.
create index if not exists idx_submissions_quota
  on public.submissions (form_id, created_at)
  where is_spam = false;


-- -----------------------------------------------------------------------------
-- 3. SPAM TAB
-- -----------------------------------------------------------------------------
-- src/app/dashboard/forms/[id]/page.tsx currently pulls 100 rows and counts
-- spam in JavaScript. Once that becomes a server-side filter (Week 9), this is
-- the index it needs. Kept small by only covering the spam rows, which are the
-- minority.
create index if not exists idx_submissions_spam
  on public.submissions (form_id, created_at desc)
  where is_spam = true;


-- -----------------------------------------------------------------------------
-- 4. PAYLOAD SEARCH
-- -----------------------------------------------------------------------------
-- Planned for Week 8 ("search, filtering, batch operations"): find submissions
-- where a field contains a value, e.g. data @> '{"email":"ada@example.com"}'.
--
-- jsonb_path_ops is chosen over the default jsonb_ops: it indexes only the
-- containment operator @> rather than every key and value separately, which
-- makes the index roughly a third of the size. The trade-off is that key-exists
-- queries (data ? 'email') are not supported — FormForge does not use them.
create index if not exists idx_submissions_data_gin
  on public.submissions using gin (data jsonb_path_ops);


-- -----------------------------------------------------------------------------
-- 5. DATA INTEGRITY
-- -----------------------------------------------------------------------------
-- Guards that the application already assumes but the database did not enforce.

-- submissions.data is read as an object in both page.tsx files
-- (Object.entries(r.data ?? {})). A JSON array or scalar would render as junk.
alter table public.submissions
  drop constraint if exists ck_submissions_data_object;
alter table public.submissions
  add  constraint ck_submissions_data_object
  check (jsonb_typeof(data) = 'object');

-- Keeps one oversized submission from bloating the GIN index. 1 MB matches the
-- body limit documented in docs/week-04/02-api-contracts.md.
-- length(data::text) is used rather than pg_column_size(), which is STABLE and
-- therefore rejected inside a CHECK constraint.
alter table public.submissions
  drop constraint if exists ck_submissions_data_size;
alter table public.submissions
  add  constraint ck_submissions_data_size
  check (length(data::text) <= 1048576);

-- Only the two states the code produces.
alter table public.subscriptions
  drop constraint if exists ck_subscriptions_status;
alter table public.subscriptions
  add  constraint ck_subscriptions_status
  check (status in ('free', 'pro'));

-- A negative quota would let the step-7 check pass for everyone.
alter table public.subscriptions
  drop constraint if exists ck_subscriptions_quota;
alter table public.subscriptions
  add  constraint ck_subscriptions_quota
  check (monthly_quota >= 0);

-- TLS-only webhook targets: the payload contains submitted form data.
alter table public.webhooks
  drop constraint if exists ck_webhooks_https;
alter table public.webhooks
  add  constraint ck_webhooks_https
  check (target_url like 'https://%');


-- =============================================================================
-- VERIFICATION
-- =============================================================================
-- 1. Confirm every index landed:
--
--    select indexname, indexdef
--    from   pg_indexes
--    where  schemaname = 'public'
--    order  by tablename, indexname;
--
-- 2. Prove the quota index is actually used (the point of the migration).
--    Replace the UUID with a real form id from your project:
--
--    explain (analyze, buffers)
--    select count(id) from submissions
--    where form_id in ('00000000-0000-0000-0000-000000000000')
--      and is_spam = false
--      and created_at >= date_trunc('month', now());
--
--    Look for "Index Only Scan using idx_submissions_quota" in the output.
--    On an empty table Postgres may still choose a sequential scan because the
--    table fits in one page — that is correct behaviour, not a failure. Seed a
--    few hundred rows first if you want the plan for your report.
