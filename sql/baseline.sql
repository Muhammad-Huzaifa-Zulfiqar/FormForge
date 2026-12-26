-- =============================================================================
-- FormForge — baseline schema (Week 1 tables, reconstructed)
-- =============================================================================
-- WHY THIS FILE EXISTS
-- `forms` and `submissions` were created by hand in the Supabase Table Editor
-- during Week 1, so no CREATE TABLE for them was ever committed. Everything
-- after it (docs/schema-week2.sql, sql/week3.sql) only ALTERs them, which means
-- the database cannot be rebuilt from this repository alone.
--
-- This file closes that gap. The column list was reconstructed from:
--   * the ALTER statements in docs/schema-week2.sql
--   * every .select() / .insert() in src/app/**/route.ts and src/app/dashboard/**
--   * the Form / Submission schemas in docs/api-spec.yaml
--
-- ⚠ VERIFY BEFORE TRUSTING. Run the check query at the bottom of this file
-- against your real Supabase project and fix any mismatch. Do NOT run the
-- CREATE TABLE statements on a database that already has data — they are here
-- so a *fresh* environment (a reviewer's machine, CI, a new Supabase project)
-- can be built from scratch.
-- =============================================================================

-- Supabase provides this, but a bare Postgres container does not.
create extension if not exists pgcrypto;


-- -----------------------------------------------------------------------------
-- forms
-- -----------------------------------------------------------------------------
create table if not exists public.forms (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users (id) on delete cascade,
  name           text not null,
  notify_email   text,
  webhook_url    text,                      -- legacy single-webhook field; see note below
  recaptcha_on   boolean not null default false,
  allowed_domain text,
  created_at     timestamptz not null default now()
);

comment on column public.forms.webhook_url is
  'Legacy. Superseded by the webhooks table (docs/schema-week2.sql). Kept only because docs/api-spec.yaml still advertises it. Resolve in Week 8.';
comment on column public.forms.allowed_domain is
  'Bare hostname, e.g. example.com — NOT an origin. src/app/f/[id]/route.ts compares it against new URL(origin).hostname.';


-- -----------------------------------------------------------------------------
-- submissions
-- -----------------------------------------------------------------------------
create table if not exists public.submissions (
  id         uuid primary key default gen_random_uuid(),
  form_id    uuid not null references public.forms (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  is_spam    boolean not null default false,
  ip_hash    text,
  created_at timestamptz not null default now()
);

comment on column public.submissions.data is
  'Arbitrary submitted fields. Reserved keys (_gotcha, g-recaptcha-response, _redirect) are stripped before insert.';
comment on column public.submissions.ip_hash is
  'Salted SHA-256 of the client IP (src/lib/spam.ts hashIp). The raw IP is never stored.';


-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------
-- The route handlers rely on RLS rather than WHERE owner_id = ... clauses:
-- src/app/api/forms/route.ts says "RLS guarantees users only ever see their own
-- forms". That guarantee lives here, so it belongs in version control.
--
-- The public ingest path (src/app/f/[id]/route.ts) uses createAdminClient(),
-- i.e. the service_role key, which bypasses RLS by design — it has to write a
-- submission on behalf of an anonymous visitor.

alter table public.forms       enable row level security;
alter table public.submissions enable row level security;

drop policy if exists "owners manage their forms" on public.forms;
create policy "owners manage their forms" on public.forms
  for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "owners read their submissions" on public.submissions;
create policy "owners read their submissions" on public.submissions
  for select
  using (
    exists (
      select 1 from public.forms f
      where f.id = submissions.form_id
        and f.owner_id = auth.uid()
    )
  );

drop policy if exists "owners delete their submissions" on public.submissions;
create policy "owners delete their submissions" on public.submissions
  for delete
  using (
    exists (
      select 1 from public.forms f
      where f.id = submissions.form_id
        and f.owner_id = auth.uid()
    )
  );


-- =============================================================================
-- VERIFICATION — run this against your real project and compare the output
-- with the CREATE TABLE statements above.
-- =============================================================================
-- select table_name, column_name, data_type, is_nullable, column_default
-- from   information_schema.columns
-- where  table_schema = 'public'
--   and  table_name in ('forms','submissions','files','webhooks','webhook_logs','subscriptions')
-- order  by table_name, ordinal_position;
--
-- select tablename, policyname, cmd, qual
-- from   pg_policies
-- where  schemaname = 'public'
-- order  by tablename, policyname;
