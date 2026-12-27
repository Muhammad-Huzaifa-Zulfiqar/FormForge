# Admin portal

At `/admin`, for accounts with the admin role. Everybody else gets "not found".

| Page | What it is for |
|---|---|
| Overview | Messages, spam, webhook attempts and new users over 7, 30 or 90 days, with charts |
| Users | Find an account, change its monthly messages, suspend it, or make it an admin |
| Failed jobs | Webhooks and email alerts that failed 5 times, with **Send again** |
| Audit log | Who changed what, with the old and the new value |

## Making the first admin

Nobody is an admin at first. After running `sql/admin-portal.sql`, run this once in Supabase > SQL Editor, with the
email address of the account:

```sql
insert into public.accounts (user_id, role)
select id, 'admin' from auth.users where lower(email) = lower('you@example.com')
on conflict (user_id) do update set role = 'admin'
returning role;
```

It should answer `admin`. After that, admins can add other admins on the Users page.

## How access is controlled

There are two roles, `user` and `admin`, in the table `accounts`. An account without a row there is a normal user.

1. **The website** checks the role at the top of every admin page and action.
2. **The database** checks it again. The website calls the `admin_...` functions with the visitor's own session, and
   each function starts by refusing everybody but admins. A mistake in the website cannot open the portal.

Nobody can write to `accounts` directly, not even with the server key. Only `admin_update_user()` can, and it writes
the audit log in the same step. Admins cannot change their own role or suspend themselves, so one admin always remains.

## What admins do not see

- What messages say. The portal only counts them.
- Full webhook addresses, because they can contain a password. Only the website name is shown.

## Suspending an account

Its forms stop accepting messages and answer `403`. The user can still log in, read and export the messages they have,
and sees a notice on the dashboard. A suspended admin loses the portal.

## Limits

- The audit log covers changes made in the portal, not changes made in the Supabase dashboard.
- Webhook attempts disappear from the charts when their webhook or message is deleted.
