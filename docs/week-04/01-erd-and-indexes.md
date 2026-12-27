# Week 4 · Deliverable 1 — ER Diagram & Indexing Definitions

**Project:** FormForge (PTUT-PRJ-030) · **Week 4 of 12** · **Student:** Muhammad Huzaifa
**Database:** Supabase (PostgreSQL 15) · **Migrations:** [`sql/baseline.sql`](../../sql/baseline.sql), [`docs/schema-week2.sql`](../schema-week2.sql), [`sql/week3.sql`](../../sql/week3.sql), [`sql/week4.sql`](../../sql/week4.sql)

---

## 1. Scope of this document

Weeks 1–3 built the schema incrementally and directly in the Supabase Table Editor. Week 4's job is
to turn that into a **documented, reproducible, indexed** model. Three concrete outcomes:

1. An ER diagram of the schema as it actually exists (§2).
2. The missing baseline DDL, so the database can be rebuilt from this repository (§3).
3. Index definitions derived from the queries the code really runs (§5).

---

## 2. Entity–Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--o{ FORMS : "owns"
    AUTH_USERS ||--|| SUBSCRIPTIONS : "is billed under"
    FORMS      ||--o{ SUBMISSIONS : "collects"
    FORMS      ||--o{ WEBHOOKS : "notifies through"
    SUBMISSIONS ||--o{ FILES : "attaches"
    WEBHOOKS   ||--o{ WEBHOOK_LOGS : "records"
    WEBHOOKS   ||--o{ WEBHOOK_DELIVERIES : "queues"
    SUBMISSIONS ||--o| EMAIL_ALERTS : "alerts by"
    SUBMISSIONS ||--o{ WEBHOOK_DELIVERIES : "is sent by"
    WEBHOOK_DELIVERIES ||--o{ WEBHOOK_LOGS : "is tried in"
    AUTH_USERS ||--o| ACCOUNTS : "has the role in"

    AUTH_USERS {
        uuid id PK "managed by Supabase Auth"
        text email
        timestamptz created_at
    }

    FORMS {
        uuid id PK "also the public endpoint path"
        uuid owner_id FK
        text name
        text notify_email
        text webhook_url "legacy, see 2.2"
        boolean recaptcha_on
        text allowed_domain
        timestamptz created_at
    }

    SUBMISSIONS {
        uuid id PK
        uuid form_id FK
        jsonb data
        boolean is_spam
        smallint spam_score "0 to 100, added by sql/spam-scoring.sql"
        text_array spam_reasons
        text ip_hash "salted SHA-256"
        timestamptz created_at
    }

    FILES {
        uuid id PK
        uuid submission_id FK
        text storage_path
        int size_bytes
        text field "added by sql/file-uploads.sql"
        text filename
        text mime
    }

    WEBHOOKS {
        uuid id PK
        uuid form_id FK
        text target_url
        boolean active
        text secret "added by sql/webhooks.sql"
        timestamptz created_at
    }

    WEBHOOK_DELIVERIES {
        uuid id PK "table added by sql/webhooks.sql"
        uuid webhook_id FK
        uuid submission_id FK
        text status "pending, running, done, failed"
        int attempts
        timestamptz run_at
        timestamptz locked_at
        text last_error
        timestamptz created_at
    }

    EMAIL_ALERTS {
        uuid id PK "table added by sql/email-alerts.sql"
        uuid submission_id FK "unique"
        text status "pending, running, done, failed"
        int attempts
        timestamptz run_at
        timestamptz locked_at
        text last_error
        timestamptz created_at
    }

    ACCOUNTS {
        uuid user_id PK, FK "table added by sql/admin-portal.sql"
        text role "user, admin"
        boolean suspended
        timestamptz updated_at
    }

    AUDIT_LOG {
        bigint id PK "table added by sql/admin-portal.sql"
        uuid actor_id "no foreign key, entries outlive accounts"
        text actor_email
        text action
        text target
        jsonb detail "old and new values"
        timestamptz created_at
    }

    WEBHOOK_LOGS {
        uuid id PK
        uuid webhook_id FK
        int status_code
        timestamptz sent_at
        uuid delivery_id FK
        int attempt
        text error
    }

    SUBSCRIPTIONS {
        uuid id PK
        uuid user_id FK
        text stripe_customer_id
        text status
        int monthly_quota
    }
```

### 2.1 Cardinality & delete rules

| Relationship | Cardinality | Delete rule | Where it is declared |
|---|---|---|---|
| `auth.users` → `forms` | 1 : N | `CASCADE` | `sql/baseline.sql` |
| `auth.users` → `subscriptions` | 1 : 1 | `CASCADE` | `docs/schema-week2.sql`; uniqueness enforced by `idx_subscriptions_user` in `sql/week4.sql` |
| `forms` → `submissions` | 1 : N | `CASCADE` | `sql/baseline.sql` |
| `forms` → `webhooks` | 1 : N | `CASCADE` | `docs/schema-week2.sql` |
| `submissions` → `files` | 1 : N (0 for now) | `CASCADE` | `docs/schema-week2.sql` |
| `webhooks` → `webhook_logs` | 1 : N | `CASCADE` | `docs/schema-week2.sql` |

### 2.2 Three modelling decisions worth defending in the viva

**The form's primary key *is* the public endpoint.** `src/app/f/[id]/route.ts` takes the form's own
UUID in the URL. A v4 UUID has 122 bits of entropy, so it is not guessable, and this avoids a second
identifier column. The cost is that the endpoint cannot be rotated without changing the primary key —
if a URL leaks and gets spammed, the only remedy today is to delete the form. A separate rotatable
`endpoint_key` column is the fix; it is recorded as a Week 8 item rather than done now, because
rotation also needs a grace period and that is a feature, not a modelling change.

**IP addresses are stored hashed, not raw.** `submissions.ip_hash` holds
`SHA-256(IP_HASH_SALT + ':' + ip)` from `src/lib/spam.ts`. Rate limiting only needs to know that two
requests came from the same client, which equality on a hash gives. The raw address is never written
to the database, so a dump of the `submissions` table contains no personal network identifier. The
trade-off is that per-subnet analysis and geo-lookup become impossible — an acceptable loss for a
contact-form product, and the right default under GDPR data minimisation.

**`forms.webhook_url` duplicates the `webhooks` table.** Week 1 put a single `webhook_url` column on
`forms`; Week 2 added a proper one-to-many `webhooks` table. Both still exist, and
`docs/api-spec.yaml` still advertises the column. This is genuine schema debt. It is documented here
rather than silently dropped, because removing a column that the published API contract mentions is a
breaking change that belongs in the Week 8 integrations milestone.

---

## 3. Reproducibility gap closed this week

`docs/schema-week2.sql` begins with `alter table forms add column …`, and `sql/week3.sql` adds
indexes and a trigger. Neither file ever creates `forms` or `submissions` — those were made by hand
in the Supabase UI. **The database therefore could not be rebuilt from the repository**, which also
means CI can never spin up a real database to test against.

`sql/baseline.sql` reconstructs those two tables, from the `ALTER` statements, from every
`.select()` / `.insert()` in the codebase, and from the `Form` / `Submission` schemas in
`docs/api-spec.yaml`. It also version-controls the row-level security policies that
`src/app/api/forms/route.ts` already relies on in a comment ("RLS guarantees users only ever see
their own forms") but which existed nowhere in the repo.

The file carries a verification query; run it against the live project and reconcile any difference
before treating the reconstruction as authoritative.

---

## 4. Normalisation

The relational part of the schema is in **3NF**:

| Form | Check | Result |
|---|---|---|
| 1NF | Atomic attributes | Yes. `submissions.data` is `JSONB` by design — the field names a visitor submits are unknowable at design time, which is the whole premise of the product. Modelling them as an EAV table would multiply row count by field count for no query benefit. |
| 2NF | No partial dependency | Yes — every table has a single-column `uuid` primary key, so partial dependency cannot arise. |
| 3NF | No transitive dependency | Yes, with one violation: `forms.webhook_url` (§2.2), which is retired in Week 8. |

There are **no denormalised counters**. `src/app/dashboard/forms/[id]/page.tsx` counts submissions by
fetching rows and counting in JavaScript, and it caps at `.limit(100)` — so the figure shown is wrong
once a form passes 100 submissions. The fix is a server-side `count`, which §5 indexes for; the
cached-counter optimisation is deliberately **not** introduced, because at this scale an indexed
`count` is fast enough and a cached counter would add a drift-reconciliation problem for no gain.

---

## 5. Indexing definitions

### 5.1 Already present (Week 3)

| Index | Columns | Serves |
|---|---|---|
| `idx_submissions_form_created` | `(form_id, created_at)` | Submission list on the form detail page |
| `idx_submissions_form_ip` | `(form_id, ip_hash, created_at)` | Per-IP rate limit, `/f/[id]` step 5 |

### 5.2 Added this week — `sql/week4.sql`

The main finding is that **five foreign keys had no index**. PostgreSQL indexes the referenced side
of a foreign key (the primary key) but never the referencing side, so each of these was a sequential
scan, and each `ON DELETE CASCADE` had to scan the whole child table.

| Index | Columns | Query it serves | Evidence |
|---|---|---|---|
| `idx_forms_owner_created` | `(owner_id, created_at DESC)` | Owner's form list; quota lookup of all forms for a user | `src/app/dashboard/page.tsx`, `src/app/f/[id]/route.ts` step 7 |
| `idx_subscriptions_user` | `(user_id)` **unique** | Quota lookup; RLS policy `read own subscription`. Unique also stops the `handle_new_user()` trigger creating a duplicate row | `src/app/f/[id]/route.ts` step 7, `sql/week3.sql` |
| `idx_files_submission` | `(submission_id)` | Attachment lookup; cascade delete | `docs/schema-week2.sql` |
| `idx_webhooks_form_active` | `(form_id) WHERE active` | Webhook fan-out (Week 8) | `docs/schema-week2.sql` |
| `idx_webhook_logs_webhook_sent` | `(webhook_id, sent_at DESC)` | Delivery history panel (Week 8/9) | `docs/schema-week2.sql` |
| `idx_submissions_quota` | `(form_id, created_at) WHERE NOT is_spam` | **Hottest query in the app** — the monthly quota count on every submission | `src/app/f/[id]/route.ts` step 7 |
| `idx_submissions_spam` | `(form_id, created_at DESC) WHERE is_spam` | Spam tab, once filtering moves server-side | `src/app/dashboard/forms/[id]/page.tsx` |
| `idx_submissions_data_gin` | GIN `(data jsonb_path_ops)` | Payload search (Week 8) | planned |

**Why partial indexes.** The quota query filters `is_spam = false`. The existing
`(form_id, created_at)` index serves the other two predicates but still reads spam rows from the
index and discards them. Moving the predicate into the index removes those rows from it altogether,
which shrinks the index and allows an index-only scan — on the one query that runs for every single
submission the system receives.

**Why `jsonb_path_ops`.** It indexes only the containment operator `@>` instead of every key and
value separately, giving an index roughly a third the size of the default `jsonb_ops`. The cost is
that key-existence queries (`data ? 'email'`) are not supported; FormForge does not use them.

### 5.3 Considered and rejected

| Candidate | Why not |
|---|---|
| `submissions(is_spam)` alone | Two distinct values; a sequential scan is cheaper than the index. Useful only as a partial-index predicate, which is how it is used above. |
| `submissions(created_at)` alone | No query filters on time without also filtering on `form_id`; the composite indexes already lead with `form_id`. |
| `forms(name)` | Form lists are per-owner and tiny (single digits). `idx_forms_owner_created` already narrows enough. |
| Monthly partitioning of `submissions` | The table is in the low thousands of rows. Partitioning at this size adds planning overhead and complicates foreign keys for no measurable gain. Revisit past ~1 M rows. |

### 5.4 Integrity constraints added

`sql/week4.sql` also adds `CHECK` constraints for invariants the application already assumes but the
database did not enforce: `data` must be a JSON object (both dashboard pages call
`Object.entries(r.data ?? {})` and would render an array as junk), `data` must be ≤ 1 MB,
`subscriptions.status` must be `free` or `pro`, `monthly_quota` must be non-negative, and
`webhooks.target_url` must be `https://` — the payload carries submitted form data.

---

## 6. Verification performed

- Every entity, attribute and foreign key in §2 is matched against a line of committed SQL or a
  query in `src/`, cited in the tables above.
- Each index in §5.2 names the file and step of the query it serves.
- `sql/week4.sql` ends with an `EXPLAIN (ANALYZE, BUFFERS)` recipe for the quota query, to prove
  `idx_submissions_quota` is chosen rather than assumed.

**Not yet verified:** neither `sql/baseline.sql` nor `sql/week4.sql` has been executed — see
[README.md](README.md) step 4 for how to run them and what to capture for the report. On an empty
table PostgreSQL may legitimately still pick a sequential scan because the whole table fits in one
page; seed a few hundred rows before capturing a plan.
