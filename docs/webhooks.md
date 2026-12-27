# Webhooks

FormForge can tell another website or app each time a form receives a message. Add an address under
**Dashboard > your form > Alerts and webhooks**. Each form can have up to 3.

## What is sent

A `POST` request with a JSON body:

```json
{
  "event": "submission.created",
  "form": { "id": "…", "name": "Contact" },
  "submission": {
    "id": "…",
    "created_at": "2026-12-26T14:46:55Z",
    "data": { "name": "Ada", "message": "Hello" },
    "files": [{ "id": "…", "field": "cv", "filename": "cv.pdf", "mime": "application/pdf", "size_bytes": 552 }]
  }
}
```

Files are listed but not included. Download them from the dashboard.

| Header | Meaning |
|---|---|
| `X-FormForge-Delivery` | Stays the same when a message is sent again. Use it to ignore repeats |
| `X-FormForge-Timestamp` | When it was sent, in seconds |
| `X-FormForge-Signature` | `sha256=` and an HMAC-SHA256 of `timestamp.body`, made with the signing secret |

Messages marked as spam are not sent, unless you move them back with **Not spam** (see [spam.md](spam.md)).

## Checking the signature

Do this on the text of the body exactly as it arrived, before parsing it:

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

function isFromFormForge(headers, rawBody, secret) {
  const time = headers['x-formforge-timestamp']
  if (!(Math.abs(Date.now() / 1000 - Number(time)) < 300)) return false // older than 5 minutes
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(`${time}.${rawBody}`).digest('hex'))
  const received = Buffer.from(headers['x-formforge-signature'] ?? '')
  return expected.length === received.length && timingSafeEqual(expected, received)
}
```

## Retries

Any answer from 200 to 299 within 8 seconds counts as delivered. Redirects do not. Otherwise FormForge
tries again after about 30 seconds, then 2, 8 and 32 minutes. After 5 attempts the delivery is marked
**Failed**, and the owner can send it again from the dashboard.

## How it works

1. A database trigger queues one row in `webhook_deliveries` in the same step that saves the message, so
   neither can exist without the other.
2. The form endpoint answers the visitor, then sends what is due (`src/lib/webhooks.ts`).
3. For retries, the Supabase scheduler checks every minute and calls `POST /api/cron/webhooks` when
   something is waiting (`sql/webhooks.sql`). If the site's address changes, change it there too.

Webhooks only go to public `https` addresses. The address is checked at the moment of connecting, so a
webhook cannot be used to reach a private network.
