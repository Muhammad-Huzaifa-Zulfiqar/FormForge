# Week 4 · Deliverable 2 — API Endpoint Contracts

**Project:** FormForge (PTUT-PRJ-030) · **Week 4 of 12**
**Machine-readable spec:** [`docs/api-spec.yaml`](../api-spec.yaml) (OpenAPI 3.0.3) — authoritative
**This document:** the narrative contract, the implemented-vs-planned split, and the corrections Week 4 makes to the spec

---

## 1. Why REST, not GraphQL

The milestone allows either. REST is already chosen and the decision should be stated, not revisited:

FormForge's core promise is that a plain HTML form works with **no JavaScript at all** —
`<form action="https://…/f/{id}" method="POST">` and nothing else. The browser sends
`application/x-www-form-urlencoded` and follows a `303` redirect natively. GraphQL requires a JSON
body and therefore a client script, which would defeat the product. `src/app/f/[id]/route.ts`
already handles both form-encoded and JSON bodies for exactly this reason.

A read-only GraphQL layer over the dashboard queries remains a possible Week 8 stretch goal, where
field-selective queries would genuinely help the analytics screen.

---

## 2. Implementation status

This is the most important table in the deliverable. Before this week `docs/api-spec.yaml` documented
**11 operations, of which 3 existed in code** — and a 4th, `OPTIONS /f/{id}`, existed in code but was
missing from the spec entirely. A specification that silently describes unbuilt endpoints is a
specification nobody can trust, so the split is now explicit in the spec itself.

The spec now carries 12 operations: **4 implemented, 8 planned**, each tagged with
`x-implementation-status` and, where planned, `x-planned-milestone`.

| Method & path | Spec | Code | Status |
|---|---|---|---|
| `POST /f/{id}` | ✅ | `src/app/f/[id]/route.ts` | **Implemented** |
| `OPTIONS /f/{id}` | ✅ *(added Week 4)* | `src/app/f/[id]/route.ts` | **Implemented** — was missing from the spec |
| `GET /api/forms` | ✅ | `src/app/api/forms/route.ts` | **Implemented** |
| `POST /api/forms` | ✅ | `src/app/api/forms/route.ts` | **Implemented** |
| `PATCH /api/forms/{id}` | ✅ | `src/app/api/forms/[id]/route.ts` | **Implemented** (Week 9 work, name only) |
| `DELETE /api/forms/{id}` | ✅ | `src/app/api/forms/[id]/route.ts` | **Implemented** (Week 9 work) |
| `GET /api/forms/{id}/submissions` | ✅ | — | Planned — Week 6 (dashboard reads Supabase directly today) |
| `GET /api/forms/{id}/export.csv` | ✅ | — | Planned — Week 8 |
| `POST /api/forms/{id}/webhooks` | ✅ | `src/app/api/forms/[id]/webhooks/route.ts` | **Implemented** (Week 8 work) |
| `DELETE /api/webhooks/{id}` | ✅ | `src/app/api/webhooks/[id]/route.ts` | **Implemented** (Week 8 work) |
| `POST /api/billing/checkout` | ✅ | — | Planned — Week 8 |
| `POST /api/billing/stripe-webhook` | ✅ | — | Planned — Week 8 |

✅ **Done.** `x-implementation-status` is now on every operation in `api-spec.yaml`, planned ones
also carry `x-planned-milestone`, and `OPTIONS /f/{id}` is documented with its CORS response headers.

---

## 3. Corrections Week 4 makes to the spec

Comparing the spec line by line against the route handlers turned up four real mismatches. Each is a
defect in the contract, not a nice-to-have.

✅ **All four are now applied to `docs/api-spec.yaml`.** The YAML was re-parsed afterwards and every
`$ref` resolves.

### 3.1 Monthly quota returns `402`, not `429`

`api-spec.yaml` defines one response, `TooManyRequests` (429), described as *"Rate limit or monthly
quota exceeded"*. The code returns **two different codes**:

| Condition | Code returned | `src/app/f/[id]/route.ts` |
|---|---|---|
| More than 5 submissions per minute from one IP | `429` | step 5 |
| Monthly plan quota reached | **`402 Payment Required`** | step 7 |

`402` is the right choice — the caller should stop and the owner should upgrade, which is a different
remedy from "retry later". The **spec is wrong**, and must gain a `PaymentRequired` response on
`POST /f/{id}`. A client that only handles `429` currently misreads a quota wall as a rate limit and
retries forever.

### 3.2 Honeypot returns `200 { ok: true }`

Not a defect, but undocumented behaviour that looks like one. When the `_gotcha` field is filled, the
submission is stored with `is_spam = true` and the response is a normal success — deliberately, so
bots cannot detect the filter and adapt. The spec's `200` description should say so explicitly, or a
future developer will "fix" it.

### 3.3 `allowed_domain` is a hostname, not an origin

The spec types it as a plain string. The code does
`new URL(origin ?? referer).hostname !== form.allowed_domain`, so the stored value must be
`example.com` — **not** `https://example.com`, which never matches. This needs to be stated in the
spec's `FormInput` schema, and validated on write, or users will silently lock themselves out of
their own forms.

### 3.4 CORS is `*`, and the spec does not mention it

`src/app/f/[id]/route.ts` sets `Access-Control-Allow-Origin: '*'` unconditionally, even when
`allowed_domain` is set. This is correct for the product — any static site must be able to post —
and the domain allow-list is enforced server-side rather than by CORS, which is the right layering
since CORS is not a security control. But it is load-bearing behaviour that belongs in the contract.

---

## 4. Contract — `POST /f/{id}` (public ingest)

The one endpoint that defines the product. Specified in full because it is the only one a third
party integrates against.

**Auth:** none — the form UUID is the capability.
**Content types:** `application/x-www-form-urlencoded`, `multipart/form-data`, `application/json`.

### 4.1 Reserved fields

Stripped from the stored payload before insert:

| Field | Effect |
|---|---|
| `_gotcha` | Honeypot. Non-empty ⇒ stored as spam, `200 { ok: true }` returned anyway |
| `_redirect` | On success, respond `303` to this URL. Must be on `allowed_domain` or, when that is not set, on the submitting site; otherwise ignored |
| `g-recaptcha-response` | Verified against Google when `recaptcha_on` is true |

### 4.2 Processing order

The sequence matters and is worth reproducing in the report, because each step is a cheaper filter
than the next:

1. Resolve form by UUID → `404` if unknown.
2. If `allowed_domain` is set, compare the hostname of `Origin` (falling back to `Referer`) → `403`.
3. Parse body by content type → `400` if unparseable.
4. Hash the client IP; strip reserved fields; more than 100,000 characters → `413`.
5. Rate limit: > 5/min for this IP and form → `429`, or `200` without storing when the honeypot is filled in.
6. reCAPTCHA, only if enabled → `400`.
7. Honeypot check → store as spam, return `200`.
8. Score the message; 50 or more points means spam (`docs/spam.md`). The answer does not change.
9. Monthly quota across all the owner's forms, not checked for spam → `402`.
10. Insert → `500` on failure.
11. `303` to `_redirect`, else `200 { ok: true }`.

### 4.3 Responses

| Status | Body | Condition |
|---|---|---|
| `200` | `{ "ok": true }` | Stored, or honeypot-trapped |
| `303` | — | `_redirect` present and valid |
| `400` | `{ "error": "Invalid body" \| "reCAPTCHA failed" }` | Unparseable body, or failed captcha |
| `403` | `{ "error": "Domain not allowed" }` | Origin hostname ≠ `allowed_domain` |
| `404` | `{ "error": "Form not found" }` | Unknown UUID |
| `413` | `{ "error": "The message is too long" }` | More than 100,000 characters, or too many or too large files |
| `429` | `{ "error": "Too many submissions" }` | > 5/min per IP per form |
| `402` | `{ "error": "Monthly quota reached" }` | Plan quota exhausted — **missing from spec** |
| `500` | `{ "error": "Could not save submission" }` | Insert failed |

### 4.4 Known contract weaknesses

Recorded now so they are design decisions rather than oversights found at the viva:

- **The error body is `{ error: string }`,** not a structured object. There is no machine-readable
  code or field-level detail, so a client cannot distinguish "reCAPTCHA failed" from "Invalid body"
  except by matching English prose. Adopting a `{ error: { code, message } }` shape is a Week 9 item;
  doing it now would break the two routes already written.
- **The rate limit is counted with a database query,** not a counter, so it costs a round trip on
  every submission and is not atomic — two concurrent requests can both pass the check.
- **No `Idempotency-Key`.** A double-submitted form creates two rows.

---

## 5. Contract — `GET` / `POST /api/forms`

**Auth:** Supabase session cookie. Both handlers call `supabase.auth.getUser()` and return
`401 { error: 'Unauthorized' }` when absent.

**Tenant isolation is enforced by RLS, not by the query.** `GET` runs
`.from('forms').select('*')` with no `WHERE owner_id`; the policy in `sql/baseline.sql` restricts
rows to `auth.uid() = owner_id`. This is the stronger design — a missing filter in a future query
cannot leak another user's forms — and it is why the policies had to be brought into version control
this week.

| Operation | Request | Success | Errors |
|---|---|---|---|
| `GET /api/forms` | — | `200` array of `Form`, newest first | `401`, `500` |
| `POST /api/forms` | `{ name: string, notify_email?: string }` | `201` the created `Form` | `400 name must have 1 to 100 characters`, `401`, `500` |

`POST` defaults `notify_email` to the signed-in user's email and accepts no other address (null turns alerts off). `name` is the only required field; it
has 1 to 100 characters after extra spaces are removed (bound added in Week 9, together with `PATCH`).

---

## 6. Conventions (as actually implemented)

| Concern | Current behaviour | Target |
|---|---|---|
| Versioning | None — paths are `/api/forms` | Acceptable for one consumer; revisit before any public API |
| Pagination | Spec says `page` / `page_size`; dashboard uses `.limit(100)` | Implement as specified in Week 6 |
| Errors | `{ error: string }` | `{ error: { code, message } }` in Week 9 |
| Auth | Supabase session cookie; service-role key on the ingest path | Unchanged |
| Timestamps | `timestamptz`, ISO 8601 UTC | Unchanged |

---

## 7. Verification performed

Every row in §2 and §3 was checked by reading the route handler and the spec side by side. The four
mismatches in §3 are reproducible by inspection; §3.1 in particular is testable — submit past the
50/month free quota and observe `402` where the spec used to promise `429`.

After the edits, `docs/api-spec.yaml` was re-parsed with `js-yaml` and checked programmatically:
it parses as OpenAPI 3.0.3, all 12 operations carry `x-implementation-status` (4 implemented,
8 planned), and all 12 `$ref` pointers resolve.

**Not verified:** the spec has not been run through a dedicated OpenAPI validator such as
`swagger-cli` or Redocly — that checks schema conformance, which a YAML parse does not. Add
`npx @redocly/cli lint docs/api-spec.yaml` to CI in Week 11.
