# Search, batch actions and CSV export

These are on the page of each form, under **Dashboard > your form**.

## Search and filters

- **Inbox, Spam and All** show how many messages match, counted by the database, so the numbers stay right
  above 100 messages. Each page shows 25.
- **Search** finds words in the answers, not in the field names. Up to 5 words are used, and all must appear.
  Capital letters do not matter.
- **From and To** are whole days in Pakistan time, both included.

The filters are part of the page address, so a search can be bookmarked. The database part is `search_text()`
in `sql/search.sql`. It runs with the rights of the signed-in user, so nobody can search another user's messages.

## Batch actions

Tick messages, or all on the page, to mark them as spam, move them back, export them or delete them.
**Deleting cannot be undone.** It also removes attached files and frees their storage.

## CSV export

**Export** downloads everything that matches the current tab and search, and **Export selected** only the ticked
messages. Every field name found in any message becomes a column. Attached files are listed by name only.

- One export holds up to 10,000 messages. Use the dates to split a larger one.
- Text that Excel or Google Sheets would run as a formula gets an apostrophe in front, because visitors write
  this text. Phone numbers that start with + are affected too.

## Limits

- Search reads every message of the form, which took about 0.05 seconds for 10,000 messages in a test database.
- The monthly quota counts stored messages, so deleting messages from this month frees some of it.
