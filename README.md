# FormForge

[![CI](https://github.com/Muhammad-Huzaifa-Zulfiqar/FormForge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Muhammad-Huzaifa-Zulfiqar/FormForge/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Muhammad-Huzaifa-Zulfiqar/FormForge/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Muhammad-Huzaifa-Zulfiqar/FormForge/actions/workflows/codeql.yml)

FormForge receives forms for static websites. A static site has no server, so it cannot store what visitors
type into a contact form. With FormForge, the form sends its data to one hosted address. FormForge checks the
message, filters spam, saves it and tells the owner.

**Live site:** https://form-forge-eta.vercel.app

```html
<form action="https://form-forge-eta.vercel.app/f/YOUR_FORM_ID" method="POST">
  <input type="email" name="email" required>
  <textarea name="message" required></textarea>
  <input type="text" name="_gotcha" hidden tabindex="-1" autocomplete="off">
  <button>Send</button>
</form>
```

The hidden field `_gotcha` is a trap for bots. To accept files, add `enctype="multipart/form-data"` and a file input.

<img src="docs/images/spam.png" width="620" alt="Spam messages with their score and the reasons for it">

*Screenshots show made-up data.*

## Features

- **Form endpoint:** accepts HTML forms, files and JSON. The website needs no JavaScript.
- **Spam protection:** trap field, spam score with reasons, sending limit and optional reCAPTCHA.
- **Dashboard:** search, filters, batch actions, CSV export and form settings.
- **File uploads:** up to 5 files and 4 MB per message, checked by content and kept private.
- **Email alerts and signed webhooks:** failed deliveries are tried up to 5 times.
- **Admin portal:** statistics, users, failed jobs and an audit log. Admins never see what messages say.
- **Health check:** [`/api/health`](https://form-forge-eta.vercel.app/api/health) tests the website and the database.

<img src="docs/images/admin.png" width="620" alt="Admin portal with statistics and two charts">

## How it is built

![Architecture with three tiers](docs/diagrams/architecture.png)

| Part | Technology |
|---|---|
| Website and API | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Database, accounts and files | Supabase (PostgreSQL with row-level security) |
| Hosting | Vercel, in the same region as the database (Seoul) |
| Email | Resend |
| Tests and checks | Vitest, GitHub Actions, CodeQL |

The data flow, use case and database diagrams are in [docs/diagrams](docs/diagrams/README.md).

## Run it on your computer

You need [Node.js](https://nodejs.org) 24 and a free [Supabase](https://supabase.com) project.

**1. Get the code**

```bash
git clone https://github.com/Muhammad-Huzaifa-Zulfiqar/FormForge.git
cd FormForge
npm ci
```

**2. Create the database.** In a new Supabase project, open **SQL Editor** and run these files one after the other:

1. `sql/baseline.sql`
2. `docs/schema-week2.sql`
3. `sql/week3.sql`
4. `sql/week4.sql`
5. `sql/launch-safety.sql`
6. `sql/file-uploads.sql`
7. `sql/webhooks.sql`
8. `sql/email-alerts.sql`
9. `sql/spam-scoring.sql`
10. `sql/search.sql`
11. `sql/admin-portal.sql`

> **Before files 7 and 8:** both contain the address `https://form-forge-eta.vercel.app`, which the database calls
> to send waiting webhooks and emails. Replace it with the address of your own site.

Then run `sql/security-check.sql`. It only reads the access rules and should show `0` problems.

**3. Add the settings.** Create a file called `.env.local`. Git ignores it. Never publish the two secret values.

| Name | Needed | Value |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Address of your Supabase project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Its public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Its service-role key. **Secret** |
| `IP_HASH_SALT` | Yes | A long random text, used to hash IP addresses. **Secret** |
| `NEXT_PUBLIC_APP_URL` | On a public site | Address of your site. Without it, `http://localhost:3000` is used |
| `RESEND_API_KEY` | For email alerts | See [email alerts](docs/email-alerts.md). **Secret** |
| `EMAIL_FROM` | With your own domain | Sender of the alerts |
| `RECAPTCHA_SECRET_KEY` | For reCAPTCHA | Secret key from Google. **Secret** |

**4. Start it**

```bash
npm run dev
```

Open http://localhost:3000 and sign up. To open the admin portal, [make yourself the first admin](docs/admin-portal.md).

On your own computer, waiting webhooks and emails are sent when the next message arrives. The scheduler in Supabase
cannot reach `localhost`.

## Tests

```bash
npm run lint
npm test
npm run test:coverage
npm run build
```

There are 136 tests. They cover 98% of the lines in the libraries, API routes and server actions. Pages are not counted
and were checked by hand. GitHub runs these checks for every push, together with a check for vulnerable packages.
CodeQL scans pull requests and the main branch.

## Put it online

1. Import the repository in [Vercel](https://vercel.com/new) and add the settings from the table above.
2. Set `regions` in `vercel.json` to the region closest to your database. This made saving a message about
   4 times faster here.
3. In Supabase, open **Authentication > URL Configuration** and set the addresses from the
   [password reset guide](docs/password-reset.md).

## Documentation

| Topic | Document |
|---|---|
| Diagrams | [docs/diagrams](docs/diagrams/README.md) |
| API | [OpenAPI specification](docs/api-spec.yaml) |
| Database design and indexes | [ERD and indexes](docs/week-04/01-erd-and-indexes.md) |
| Security and OWASP Top 10 | [Security guide](docs/security.md) |
| Features | [Spam](docs/spam.md), [webhooks](docs/webhooks.md), [email alerts](docs/email-alerts.md), [search and export](docs/search-and-export.md), [form settings](docs/form-settings.md), [password reset](docs/password-reset.md), [admin portal](docs/admin-portal.md) |

## Known limits

- Online payment for a larger plan is described in the API but not built.
- Without your own domain, email alerts reach only the address of the Resend account.
- The allowed website and reCAPTCHA of a form can only be set in the database.
- Spam phrases are in English only, and files are not scanned for viruses.
- There was no load test and no test with real users.

## About

Final year project PTUT-PRJ-030 by Muhammad Huzaifa Zulfiqar.
