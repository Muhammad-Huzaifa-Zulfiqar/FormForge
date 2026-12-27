# Spam scoring

Every message gets 0 to 100 spam points. At **50 or more** it is marked as spam. Each rule that adds points
also adds a reason, shown under the message in the dashboard. The rules are in `src/lib/spam-score.ts`.

| Sign | Points |
|---|---|
| The hidden trap field (`_gotcha`) was filled in | 100, no other rules run |
| 1 link / 2 to 4 links / 5 or more links | 5 / 20 / 50 |
| HTML or BBCode link code | 40 |
| A link in a field with "name" in its name | 40 |
| Common spam phrases, such as "payday loan" | 25 each, at most 75 |
| Throwaway email address | 30 |
| Not sent by a normal browser (no user agent) | 20 |
| Mostly capital letters | 15 |
| The same character 10 times in a row | 15 |

One weak sign is never enough by itself. Phrases only match whole words, so "specialist" does not match "cialis".

## What happens to spam

- It is saved, but no email alert or webhook is sent, and it does not use the monthly quota.
- The sender gets the normal answer, so a bot cannot learn how to get past the filter.
- Attached files are kept and count as storage, because the message may be moved back. Files from bots caught
  by the trap field are not kept.

## Moving messages

**Not spam** moves a message back. It then counts toward the monthly quota and goes to the form's webhooks, once.
No email alert is sent, because the owner has just read it. **Mark as spam** does the opposite, but cannot take
back alerts or webhooks that were already sent.

## Limits

- The phrases are English only. Spam in other languages is caught by links and the other signs.
- The rules are fixed and do not learn from moved messages. A business that sells SEO services, for example,
  may need to move real messages back.
- In very long messages, only the first and last 10,000 characters are checked for most signs.
