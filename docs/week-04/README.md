# Week 4 — Database Modeling & UI Wireframes · Step-by-Step Guide

**Project:** FormForge (PTUT-PRJ-030) · **Week 4 of 12** · **Branch:** `week-04-db-modeling-wireframes`

What the portal asks for this week:

> Construct Database Entity-Relationship Diagram (ERD) with indexing definitions, specify complete
> REST/GraphQL API endpoint contracts, and design UI wireframes for 4–6 primary application screens.

Your project already has an ERD (`docs/FormForge_ER_Diagram.docx`) and an OpenAPI spec
(`docs/api-spec.yaml`) from Weeks 1–3. So Week 4 is **not** "start from nothing" — it is
*document what exists, index it properly, and close the gaps*. That reframing is what makes the week
defensible at the midterm gate.

---

## What is in this folder

| File | Deliverable |
|---|---|
| [`01-erd-and-indexes.md`](01-erd-and-indexes.md) | ERD + indexing definitions |
| [`02-api-contracts.md`](02-api-contracts.md) | API endpoint contracts |
| [`03-wireframes.md`](03-wireframes.md) | 6 screen wireframes |
| [`../../sql/baseline.sql`](../../sql/baseline.sql) | The missing `CREATE TABLE` for `forms` + `submissions` |
| [`../../sql/week4.sql`](../../sql/week4.sql) | This week's migration — 8 indexes + 5 constraints |

---

## Step 0 · Delete the stale `week-04/` folder at the repo root

There is a `week-04/` folder in your project root from an earlier draft. **It describes a different
system** — multi-tenant organisations, a custom `users` table with bcrypt, `/api/v1/*` paths, an
`endpoint_key` column, hCaptcha. None of that is FormForge as you built it. Handing it in would
contradict your own code.

Everything in this folder (`docs/week-04/`) replaces it, rewritten against your real schema.

```powershell
Remove-Item -Recurse -Force week-04
```

---

## Step 1 · Confirm you are on the right branch

```powershell
git status --short --branch
```

You should see `## week-04-db-modeling-wireframes`. Note that `package.json`,
`package-lock.json` and `test/form.html` were **already modified before this week's work** (a Next.js
`16.4.0` → `^16.4.2` bump and a much larger `test/form.html`). Those are yours, not Week 4's — commit
them separately in Step 8 so your Week 4 commit stays clean.

---

## Step 2 · Read the two documents before touching the database

Read [`01-erd-and-indexes.md`](01-erd-and-indexes.md) §2 and §5 first. You need to be able to answer
these in the viva without notes:

- Why is the form's **primary key** also its public endpoint, and what does that cost you?
- Why is `ip_hash` stored instead of the IP address?
- What is an **unindexed foreign key**, and why did you have five of them?

If any answer is not yet yours, that is the gap to close this week — not more diagram polish.

---

## Step 3 · Verify the reconstructed baseline against your live database

`sql/baseline.sql` was reconstructed by reading your `ALTER` statements and your route handlers,
because `forms` and `submissions` were created by hand in the Supabase UI and never committed.
**It is an inference. Check it before you trust it.**

Open **Supabase → SQL Editor** and run:

```sql
select table_name, column_name, data_type, is_nullable, column_default
from   information_schema.columns
where  table_schema = 'public'
  and  table_name in ('forms','submissions','files','webhooks','webhook_logs','subscriptions')
order  by table_name, ordinal_position;
```

Compare the output against the `create table` blocks in `sql/baseline.sql` and fix any difference in
the file. Also run:

```sql
select tablename, policyname, cmd, qual from pg_policies
where schemaname = 'public' order by tablename;
```

Your code comments claim RLS protects `forms` and `submissions`. If this query returns no policy for
them, **that is a live security hole**, not a documentation gap — the policies in `sql/baseline.sql`
are then the fix, and you should say so in the report.

> ⚠ Do **not** run the `create table` statements against your existing database. They are guarded with
> `if not exists`, but their purpose is rebuilding a *fresh* environment, not altering a live one.

---

## Step 4 · Run the Week 4 migration

In **Supabase → SQL Editor**, paste the whole of [`sql/week4.sql`](../../sql/week4.sql) and run it.
Every statement is `if not exists` or `drop … / add …`, so it is safe to re-run.

Expected: 8 indexes created, 5 check constraints added, no errors.

If a `CHECK` constraint fails to apply, you have existing rows that violate it — that is a useful
finding, not a problem with the migration. Find them, for example:

```sql
select id, jsonb_typeof(data) from submissions where jsonb_typeof(data) <> 'object';
```

Clean the rows, then re-run.

Then confirm the indexes landed:

```sql
select indexname, indexdef from pg_indexes
where schemaname = 'public' order by tablename, indexname;
```

---

## Step 5 · Capture one `EXPLAIN` for your report

This is the single highest-value piece of evidence in the whole week. It turns "I added indexes" into
"I measured the effect".

Seed a few hundred submissions first — on an empty table PostgreSQL correctly picks a sequential
scan, because the whole table fits in one page:

```sql
insert into submissions (form_id, data, is_spam)
select '<paste-a-real-form-uuid>', '{"email":"seed@example.com"}'::jsonb, (random() < 0.2)
from generate_series(1, 500);
```

Then run the quota query — the one that fires on **every** submission:

```sql
explain (analyze, buffers) select count(id) from submissions
where form_id in ('<paste-a-real-form-uuid>') and is_spam = false
  and created_at >= date_trunc('month', now());
```

Save the output. Look for `Index Only Scan using idx_submissions_quota`. Run the same query with
`set enable_indexscan = off;` first to get a sequential-scan plan for comparison, then
`reset enable_indexscan;`. Put both plans side by side in your report — that comparison is what an
examiner remembers.

Delete the seed rows when you are done:

```sql
delete from submissions where data->>'email' = 'seed@example.com';
```

---

## Step 6 · Fix the four contract defects in `docs/api-spec.yaml` — ✅ done

> Already applied. Review the diff with `git diff docs/api-spec.yaml` and make sure you can explain
> each change, since this is the part an examiner is most likely to question. The rest of this step
> records what changed and why.

[`02-api-contracts.md`](02-api-contracts.md) §3 lists four places where your spec and your code
disagreed. The most important is real and testable:

**Your spec promises `429` when the monthly quota runs out. Your code returns `402`.**
(`src/app/f/[id]/route.ts` step 7 returns `402 Payment Required`; step 5 returns `429` for the
per-minute rate limit.) `402` is the right code — but a client that only handles `429` currently
reads a quota wall as a rate limit and retries forever.

What was changed in `docs/api-spec.yaml`:

1. **Added `PaymentRequired` (402)** under `components.responses` and referenced it from
   `POST /f/{id}`, with an explicit note that retrying will not help — unlike 429.
2. **Narrowed `TooManyRequests` (429)** to the per-visitor rate limit only (5/minute, keyed on the
   salted IP hash), and said that quota exhaustion returns 402 instead.
3. **Documented `OPTIONS /f/{id}`**, including its three CORS response headers — implemented since
   Week 3 but absent from the spec.
4. **Documented `allowed_domain` as a bare hostname** on both `Form` and `FormInput`, with an
   `example: example.com` and a warning that a scheme or path locks you out of your own form.
5. **Added `x-implementation-status`** to all 12 operations (4 implemented, 8 planned), plus
   `x-planned-milestone` on the planned ones so the spec says *when*, not just *not yet*.

Three smaller corrections went in alongside them:

- The `Forbidden` (403) description claimed it covered "spam blocked". It does not — a tripped
  honeypot returns **200** on purpose, so a bot cannot detect the filter. The 200 description now
  says so, with a "do not fix this" note for whoever reads it next.
- `multipart/form-data` was added to the accepted request bodies, since `req.formData()` handles it.
  Non-string parts are dropped, so **file uploads are silently discarded today** — which is why the
  `files` table is still empty. Noted in the description rather than quietly left out.
- `forms.webhook_url` is marked as legacy, superseded by the `webhooks` table, with removal
  scheduled for Week 8.

Verified afterwards: the file still parses as OpenAPI 3.0.3 and all 12 `$ref` pointers resolve. It
has **not** been through a real OpenAPI validator — see §7 of
[`02-api-contracts.md`](02-api-contracts.md).

---

## Step 7 · Export the ERD as an image for your report

The ERD in `01-erd-and-indexes.md` is a Mermaid diagram. To get a PNG for a Word or PDF report:

1. Open <https://mermaid.live>.
2. Copy the whole ` ```mermaid ` block from §2 of `01-erd-and-indexes.md` (without the fence lines).
3. Paste it in, then **Actions → PNG** (or SVG, which scales better in print).
4. Save it as `docs/diagram-erd-week4.png`, matching the naming of your existing Week 3 diagrams.

Do the same for the small navigation flowchart in `03-wireframes.md` §1 if you want it in the report.

For the ASCII wireframes, paste them into Word inside a **Courier New** block, or LaTeX inside
`\begin{verbatim}` — they only line up in a monospace font.

---

## Step 8 · Check nothing broke, then commit

Week 4 adds no TypeScript, so `lint`, `build` and `test` should be untouched. Confirm it anyway —
your CI (`.github/workflows/ci.yml`) runs all three on push.

```powershell
npm run lint
```

```powershell
npm run build
```

```powershell
npm test
```

Commit Week 4 on its own, keeping your pre-existing changes separate:

```powershell
git add docs/week-04 sql/baseline.sql sql/week4.sql
```

```powershell
git commit -m "Week 4: ERD, indexing migration, API contract review, wireframes"
```

```powershell
git push -u origin week-04-db-modeling-wireframes
```

Then open a pull request, or merge to `main` if you work directly there.

---

## Step 9 · Submit the weekly report

In the PTUT portal, click **Submit Week 4 Report** and cover these points. Write it in your own
words — an advisor can tell.

**What you built**

- Documented the live Supabase schema as a 7-entity ERD (`auth.users`, `forms`, `submissions`,
  `files`, `webhooks`, `webhook_logs`, `subscriptions`), verified to 3NF.
- Closed a reproducibility gap: `forms` and `submissions` had no committed `CREATE TABLE`, so the
  database could not be rebuilt from the repository. `sql/baseline.sql` fixes that and brings the
  row-level security policies into version control.
- Added 8 indexes in `sql/week4.sql`. The main finding: **five foreign keys had no index**, so those
  lookups were sequential scans and every cascade delete scanned a whole child table.
- Added a partial index for the monthly-quota count, the hottest query in the system — it runs on
  every submission.
- Reviewed `docs/api-spec.yaml` against the route handlers, found and fixed four mismatches —
  including the quota returning `402` where the spec promised `429` — and tagged every operation
  with its implementation status, since only 4 of 12 are actually built.
- Wireframed 6 screens: the 3 that exist, plus the 3 the remaining milestones need.

**Key decisions** — pull from §2.2 of `01-erd-and-indexes.md`: the form UUID as public endpoint,
hashed IPs, and the `forms.webhook_url` duplication left for Week 8.

**Next week (Week 5 — Scaffolding & Core Auth):** branch protection on `main`; confirm the RLS
policies from Step 3; write the integration test that proves user A gets `404` (not `403`) for user
B's form.

**Be honest about what is not done.** Say which steps above you actually ran. If you did not capture
the `EXPLAIN` output, say the indexes are created but their effect is not yet measured. Advisors mark
that far better than a claim they can disprove by opening your repo.

---

## Honest status

| Item | State |
|---|---|
| ERD, API contract review, wireframes | ✅ Written, verified against your source code |
| `sql/baseline.sql` | ⚠ **Reconstructed by inference, never executed.** Step 3 verifies it |
| `sql/week4.sql` | ⚠ **Written, never executed.** No Postgres client is available here, so it has not been run anywhere — Step 4 is the first real test |
| `docs/api-spec.yaml` fixes | ✅ Applied. Parses as OpenAPI 3.0.3, all `$ref`s resolve; not run through an OpenAPI validator |
| ERD PNG export | ⬜ Not done — Step 7, needs a browser |

Steps 3–5 are the ones only you can do: they need your Supabase credentials. Step 7 needs a browser.
Everything else is written.
