# Tests and security

## Tests

| Command | What it does |
|---|---|
| `npm test` | Runs the unit tests |
| `npm run test:coverage` | Runs them and measures how much of the logic they use |

Coverage counts the logic: `src/lib`, the API routes and the server actions. Pages and visual components are left
out, because they are checked by hand in the browser. The three small files that create the Supabase clients are
left out too. The command fails below 85% of lines, statements or functions, or 80% of branches. GitHub runs it on
every push, so a change that arrives without tests is noticed.

## Automatic scans

| Scan | When | What it finds |
|---|---|---|
| `npm audit` | Every push | Known vulnerabilities in the packages of the live site. High or critical ones fail the check |
| CodeQL (`.github/workflows/codeql.yml`) | Every pull request, every push to `main`, and Mondays | Risky patterns in our own code |
| Semgrep | By hand, 27 December 2026 | 140 rules over 95 files: nothing in the app code. It asked for exact versions of the GitHub Actions, which are now pinned |
| `sql/security-check.sql` | By hand in Supabase, after every database change | Tables without row-level security, forgotten policies, functions or files that are open to the wrong people. Expect `0` and `none` |
| GitHub secret scanning | Every push | Keys that were committed by mistake |

## OWASP Top 10 (2021)

| Risk | What FormForge does |
|---|---|
| A01 Broken access control | Row-level security on every table: users only reach their own rows, also when they skip the website. The admin role is checked by the page and again by the database. Unknown and foreign forms both answer 404 |
| A02 Cryptographic failures | HTTPS only. Supabase stores passwords as bcrypt hashes. IP addresses are saved as salted hashes. Webhooks are signed with HMAC-SHA256 |
| A03 Injection | Database calls pass values separately from the query. React escapes everything it shows. Exported cells that look like formulas are defused. Emails are plain text |
| A04 Insecure design | Monthly quota, 5 messages a minute per visitor and form, at most 100,000 characters, 5 files and 4 MB. The quota is checked and used in one database step |
| A05 Security misconfiguration | Security headers on every answer (below). Errors shown to visitors never contain database messages |
| A06 Vulnerable components | `npm audit` on every push, fixed versions in `package-lock.json` |
| A07 Authentication failures | Handled by Supabase Auth. New passwords need 8 characters. A reset signs out all other devices, and "Forgot password" never tells whether an account exists |
| A08 Integrity failures | Files are checked by their contents, not only their name, and are always downloaded, never opened as a page |
| A09 Logging failures | The audit log records every admin change and cannot be edited through the website. Failed jobs are listed in the admin portal |
| A10 Server-side request forgery | Webhooks only go to public `https` addresses. The address is checked again at the moment of sending, and redirects are not followed |

## Security headers

They are set in `next.config.ts`.

| Header | Why |
|---|---|
| `Content-Security-Policy` | Pages only load scripts, styles and images from our own site, and only talk to our Supabase project |
| `X-Frame-Options`, `frame-ancestors` | No other site can show the dashboard inside a frame and trick someone into clicking |
| `X-Content-Type-Options` | Browsers do not guess file types |
| `Referrer-Policy` | Other sites do not see which form or message someone came from |
| `Permissions-Policy` | Camera, microphone and location are off |

## What Week 10 found and fixed

- **Trapped bots had no limit.** Messages caught by the hidden field were saved without the 5-a-minute limit, so a
  bot could fill the database. Now the limit counts for them too, and the bot still sees a normal answer.
- **A filled-in hidden field skipped reCAPTCHA** (found by CodeQL). On a form with reCAPTCHA, a bot could still store
  messages, though only as spam. Now reCAPTCHA is checked first.
- **Messages had no length limit** below the 4.5 MB of the host. Now it is 100,000 characters.
- **`/api/forms` showed database errors** to the caller. Now they only go to the server log.
- **reCAPTCHA had no time limit**, and an outage at Google caused an unexplained error. Now it waits 5 seconds and refuses.
- **No security headers**, apart from the HTTPS one that Vercel adds.
- **Two old rules from Week 1 in the live database.** `sql/security-check.sql` found "owners manage forms" and "owners
  read submissions". Both only let owners in, so no data was open. They were copies of the current rules and were
  removed on 27 December 2026. The check now shows 0 problems.
- **Passwords could have 6 characters.** New ones need 8, on the website and in the Supabase settings.
- **10 warnings in development packages**, 2 of them critical. None was part of the live site. All are updated.

## Known limits

- The policy still allows inline scripts (`'unsafe-inline'`). The strict alternative, a nonce, does not work with
  partial prerendering, which makes the pages open quickly.
- The limit per visitor is checked before the message is saved, so many messages at the very same moment can slip
  past it. The monthly quota cannot be passed that way.
- The monthly quota counts the messages that are stored and not marked as spam. An owner who deletes messages, or
  marks them as spam, gets that part of the quota back.
- Files are not scanned for viruses.
- There is no two-step login.
