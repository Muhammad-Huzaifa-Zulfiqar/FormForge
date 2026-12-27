# Week 4 · Deliverable 3 — UI Wireframes

**Project:** FormForge (PTUT-PRJ-030) · **Week 4 of 12**
**Required:** 4–6 primary screens · **Delivered:** 6
**Fidelity:** low-fidelity structural wireframes — layout, hierarchy and state, not visual design

> View in a **monospace** font. These paste directly into a Word report inside a `Courier New`
> block, or into LaTeX inside `\begin{verbatim}`.

---

## 1. Screen inventory

Three screens already exist in `src/app/`. Week 4 wireframes the built ones **as they are** plus the
three the remaining milestones need, so the gap between current and target UI is explicit.

| # | Screen | Route | Built? | Source / target milestone |
|---|---|---|---|---|
| S1 | Log in | `/login` | ✅ Built | `src/app/login/page.tsx` |
| S2 | Forms dashboard | `/dashboard` | ✅ Built | `src/app/dashboard/page.tsx` |
| S3 | Submissions list | `/dashboard/forms/[id]` | ✅ Built | `src/app/dashboard/forms/[id]/page.tsx` |
| S4 | Install snippet | `/dashboard/forms/[id]/install` | ⬜ Planned | Week 6 — vertical slice |
| S5 | Form settings | `/dashboard/forms/[id]/settings` | ✅ Built | Added in Week 9, see `docs/form-settings.md`. Allowed domain and reCAPTCHA are still planned |
| S6 | Usage & upgrade | `/dashboard/billing` | ⬜ Planned | Week 8 — Stripe checkout |
| S7 | Admin portal | `/admin` | ✅ Built | Added in Week 9, see `docs/admin-portal.md` |

```mermaid
flowchart LR
    S1["S1 · Log in"] --> S2["S2 · Forms dashboard"]
    S2 -->|"create form"| S4["S4 · Install snippet"]
    S2 -->|"view submissions"| S3["S3 · Submissions list"]
    S4 --> S3
    S3 <-->|"tab"| S5["S5 · Form settings"]
    S2 -->|"quota bar"| S6["S6 · Usage & upgrade"]
```

---

## 2. S1 · Log in — **built**

```
┌──────────────────────────────────────────────────────┐
│                                                      │
│              FormForge                               │
│              Form endpoints for static sites         │
│                                                      │
│   Email                                              │
│   ┌────────────────────────────────────────────┐     │
│   │ ada@example.com                            │     │
│   └────────────────────────────────────────────┘     │
│                                                      │
│   Password                                           │
│   ┌────────────────────────────────────────────┐     │
│   │ ••••••••••••                               │     │
│   └────────────────────────────────────────────┘     │
│                                                      │
│   ┌────────────────────────────────────────────┐     │
│   │                Sign in                     │     │
│   └────────────────────────────────────────────┘     │
│                                                      │
│   No account?  Sign up                               │
│                                                      │
└──────────────────────────────────────────────────────┘
```

Auth is handled by Supabase Auth, so there is no password-hashing code in this project — the
`bcrypt` work the milestone text implies was never needed. Worth saying in the viva: it is a
dependency decision, not a skipped requirement.

**States:** idle · submitting (button disabled) · error banner on invalid credentials · redirect to
`/dashboard` on success. `src/app/page.tsx` redirects `/` → `/dashboard`, and `/dashboard` redirects
to `/login` when `getUser()` returns nothing.

---

## 3. S2 · Forms dashboard — **built**

```
┌──────────────────────────────────────────────────────────────────────┐
│  My forms                              Sign out (ada@example.com)    │
│                                                                      │
│  ┌──────────────────────────────────────────┐ ┌──────────┐           │
│  │ New form name                            │ │  Create  │           │
│  └──────────────────────────────────────────┘ └──────────┘           │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ Portfolio Contact                         View submissions   │    │
│  │ http://localhost:3000/f/9f14c2a0-7b3e-4d21-8e44-6a1c2d3e4f50 │    │
│  └──────────────────────────────────────────────────────────────┘    │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ Newsletter Signup                         View submissions   │    │
│  │ http://localhost:3000/f/2c88d1b4-5a9f-4e77-b013-8d7e6f5a4b39 │    │
│  └──────────────────────────────────────────────────────────────┘    │
│                                                                      │
│  (empty state: "No forms yet.")                                      │
└──────────────────────────────────────────────────────────────────────┘
```

**Data:** `forms.select('id, name, created_at')` ordered newest first, under RLS. The endpoint URL is
built client-side from `NEXT_PUBLIC_APP_URL` + `/f/` + the form id.

**Gaps against the target UI,** each a later milestone rather than a Week 4 fix:

| Gap | Milestone |
|---|---|
| No submission count or unread badge per form | Week 6 |
| No copy-to-clipboard on the endpoint URL — it is a bare `<code>` the user must select by hand | ✅ Done in Week 9 |
| No quota indicator, although the quota is enforced on every submission | Week 8 |
| No pause/delete per form | ✅ Delete done in Week 9, pause still open |
| Create form has no loading state (server action, no pending UI) | ✅ Done in Week 9 |

---

## 4. S3 · Submissions list — **built**

```
┌──────────────────────────────────────────────────────────────────────┐
│  Back to my forms                                                    │
│  Portfolio Contact                                                   │
│  14 submissions, 3 flagged as spam                                   │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ 12/01/2027, 15:14:00                             [ Message ] │    │
│  │ email: ada@example.com                                       │    │
│  │ message: Interested in a quote for a 6-page site.            │    │
│  │ budget: 5000                                                 │    │
│  └──────────────────────────────────────────────────────────────┘    │
│  ┌══════════════════════════════════════════════════════════════┐    │
│  ║ 11/01/2027, 03:02:11                                [ Spam ] ║    │
│  ║ email: noreply@spam.biz                                      ║    │
│  ║ message: CHEAP SEO SERVICES CLICK HERE                       ║    │
│  └══════════════════════════════════════════════════════════════┘    │
│         ↑ red border = is_spam                                       │
│                                                                      │
│  (empty state: "No submissions yet. Send one from your form page     │
│   and refresh.")                                                     │
└──────────────────────────────────────────────────────────────────────┘
```

Timestamps render in `Asia/Karachi` via `toLocaleString('en-GB', …)`. Spam and real messages share
one list, distinguished by a red border and a pill.

**Two defects visible in the wireframe,** both worth stating plainly in the report:

1. **The count is wrong past 100 submissions.** The query is `.limit(100)` and the counts are
   computed in JavaScript from the returned rows, so "14 submissions, 3 flagged as spam" silently
   caps at 100. Fix is a server-side `count`; `idx_submissions_quota` and `idx_submissions_spam` in
   `sql/week4.sql` are the indexes it needs.
2. **No pagination, filtering or per-row action.** Spam cannot be tabbed away, and nothing can be
   deleted or exported. Weeks 6 and 9. (Both defects have since been fixed, see
   `docs/search-and-export.md`.)

**Target state for Week 9** — tabs and per-row actions:

```
┌──────────────────────────────────────────────────────────────────────┐
│  Portfolio Contact          [ Submissions ] [ Settings ] [ Install ] │
│  [ Inbox 11 ] [ Spam 3 ] [ All 14 ]        [ Search ]  [ Export CSV ]│
│                                                                      │
│  ☐  12/01 15:14  ada@example.com   Interested in a quote…      ⋯     │
│  ☐  11/01 09:40  grace@navy.mil    Do you support uploads?      ⋯     │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────┐      │
│  │ 2 selected   [ Mark spam ]  [ Delete ]  [ Export ]    [ ✕ ] │      │
│  └────────────────────────────────────────────────────────────┘      │
│                            [ Load more ]                             │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 5. S4 · Install snippet — **planned, Week 6**

The screen that delivers the product promise. Today the user gets a bare URL on S2 and must write
the HTML themselves.

```
┌──────────────────────────────────────────────────────────────────────┐
│  "Portfolio Contact" is ready                                        │
│  Paste this into your site. No JavaScript required.                   │
│                                                                      │
│  Your endpoint                                                       │
│  ┌──────────────────────────────────────────────┐ ┌──────────┐       │
│  │ https://formforge.app/f/9f14c2a0-7b3e-4d21…  │ │  Copy    │       │
│  └──────────────────────────────────────────────┘ └──────────┘       │
│                                                                      │
│  ┌ HTML ┬ React ┬ Astro ─────────────────────────────── Copy ──┐     │
│  │ <form action="https://formforge.app/f/9f14c2a0…"            │     │
│  │       method="POST">                                        │     │
│  │   <input type="email" name="email" required>                │     │
│  │   <textarea name="message" required></textarea>             │     │
│  │   <!-- spam honeypot: must stay empty -->                   │     │
│  │   <input type="text" name="_gotcha" tabindex="-1" hidden>   │     │
│  │   <input type="hidden" name="_redirect"                     │     │
│  │          value="https://example.com/thanks">                │     │
│  │   <button type="submit">Send</button>                       │     │
│  │ </form>                                                     │     │
│  └─────────────────────────────────────────────────────────────┘     │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────┐      │
│  │ ○ Waiting for your first submission…                       │      │
│  │   Submit the form once and this turns green.               │      │
│  └────────────────────────────────────────────────────────────┘      │
│                                            [ Open inbox → ]          │
└──────────────────────────────────────────────────────────────────────┘
```

The honeypot name is `_gotcha` and the redirect field is `_redirect` — these must match
`src/lib/spam.ts` and `src/app/f/[id]/route.ts` exactly, or the snippet silently fails. A generated
snippet removes that whole class of user error. `test/form.html` is the manual equivalent in use
today.

---

## 6. S5 · Form settings — **name and delete built, the rest planned**

Needs `PATCH /api/forms/{id}`, which is specified in `docs/api-spec.yaml` but not written.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Portfolio Contact          [ Submissions ] [ Settings ] [ Install ] │
│                                                                      │
│  Form name     ┌──────────────────────────────────┐                  │
│                │ Portfolio Contact                │                  │
│                └──────────────────────────────────┘                  │
│                                                                      │
│  Notify email  ┌──────────────────────────────────┐                  │
│                │ ada@example.com                  │                  │
│                └──────────────────────────────────┘                  │
│                                                                      │
│  ── SPAM ──────────────────────────────────────────────────────────  │
│  Honeypot      Always on. Add <input name="_gotcha" hidden> to your   │
│                form. Trapped submissions are stored, not rejected.   │
│  ☑ reCAPTCHA   Requires the Google widget in your HTML                │
│  Rate limit    5 per minute per visitor (fixed)                      │
│                                                                      │
│  ── ACCESS ────────────────────────────────────────────────────────  │
│  Allowed       ┌──────────────────────────────────┐                  │
│  domain        │ example.com                      │                  │
│                └──────────────────────────────────┘                  │
│                ⚠ Hostname only — "https://example.com" never matches │
│                Leave empty to accept submissions from anywhere.      │
│                                                                      │
│  ── DANGER ────────────────────────────────────────────────────────  │
│  Deleting a form deletes every submission.    [ Delete form ]        │
└──────────────────────────────────────────────────────────────────────┘
```

Two things the wireframe has to encode, both from §3 of
[02-api-contracts.md](02-api-contracts.md): the `allowed_domain` hostname trap gets inline help text
because the failure is silent, and delete needs typed confirmation because the cascade destroys every
submission with no recovery.

---

## 7. S6 · Usage & upgrade — **planned, Week 8**

The quota is enforced on every submission today, but it is invisible to the user until submissions
start failing with `402`.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Usage                                               Free plan        │
│  1 – 31 January 2027                                                 │
│                                                                      │
│  SUBMISSIONS THIS MONTH                                              │
│  ┌────────────────────────────────────────────────────────────┐      │
│  │  42 / 50                                                   │      │
│  │  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░                  │      │
│  │  84 % used · resets in 19 days                             │      │
│  └────────────────────────────────────────────────────────────┘      │
│                                                                      │
│  ⚠ You are close to your limit. New submissions will be rejected     │
│    once you reach 50.                        [ Upgrade to Pro ]      │
│                                                                      │
│  Spam does not count toward your quota.                              │
│                                                                      │
│  ── PER FORM ──────────────────────────────────────────────────────  │
│  Portfolio Contact      31                                           │
│  Newsletter Signup      11                                           │
└──────────────────────────────────────────────────────────────────────┘
```

**Quota warning thresholds:** neutral below 80 %, amber 80–99 %, red at 100 % with the message
"Submissions are being rejected" — matching the `402 Monthly quota reached` the ingest route
actually returns. Spam is excluded from the count, which mirrors the `is_spam = false` predicate in
the step-7 query and in `idx_submissions_quota`.

---

## 8. Cross-cutting notes

**Responsive.** Every built screen uses a single centred column (`max-w-2xl` / `max-w-3xl`) with
Tailwind defaults, so it already reflows on mobile. The Week 9 table views in S3 and S6 are the only
screens that will need real breakpoint work — plan to collapse rows into stacked cards below 768 px.

**Accessibility — current state.** Inputs on S1 and S2 are real `<input>` elements inside real
`<form>` elements, so keyboard and submit behaviour work. Three gaps to close in Week 9: the
dashboard inputs use `placeholder` instead of a `<label>`, spam status is conveyed by a red border
plus a text pill (the pill carries it, so colour is not the only channel — this one is acceptable),
and server actions give no `aria-busy` or pending state during submission. *Update: the labels and
the pending state were added in Week 9.*

**Traceability.** S1 → authentication; S2 → form management; S3 → submission capture and review;
S4 → endpoint provisioning; S5 → spam and access controls; S6 → quota and billing. These map to the
Week 2 SRS requirements — renumber against your own `FR-nn` identifiers before submitting.
