# Email alerts

FormForge emails a form's owner about each new message. Spam is skipped. Alerts are on for new forms and
can be turned off under **Dashboard > your form > Alerts and webhooks**.

## Setting it up

1. Create an account at [resend.com](https://resend.com). **Use the same email address as your FormForge
   account**, for the reason below.
2. Create an API key that can only send emails.
3. In Vercel, add it as an environment variable and redeploy:

| Name | Value |
|---|---|
| `RESEND_API_KEY` | The key. Choose the **Secret** type |
| `EMAIL_FROM` | Only with your own domain, for example `FormForge <alerts@example.com>` |

**Without your own domain,** Resend only delivers to the address of your Resend account, so other users of
your site get no emails. To change that, verify a domain in Resend and set `EMAIL_FROM`. No code changes.

The free plan allows 100 emails a day and 3,000 a month.

## Who can receive an alert

Only the owner's own address, and only after they confirmed it. `forms.notify_email` turns alerts on when it
matches the account's address and is ignored otherwise. Without this rule, anyone could enter a stranger's
address and use FormForge to flood it.

Emails are plain text, so nothing a visitor typed can run or be hidden in them.

## How it works

1. A database trigger queues a row in `email_alerts` in the same step that saves the message.
2. The form endpoint answers the visitor, then sends what is due (`src/lib/email-alerts.ts`).
3. Failed emails are tried again after about 30 seconds, then 2, 8 and 32 minutes. The Supabase scheduler
   starts these through `POST /api/cron/email-alerts` (`sql/email-alerts.sql`). If the site's address
   changes, change it there too.
4. Each alert carries an idempotency key, so Resend drops a repeat within 24 hours.

The alerts page shows why the last email failed or is waiting.
