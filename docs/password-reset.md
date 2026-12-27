# Forgot password

1. The user enters their email at `/forgot-password`. The page gives the same answer whether or not the address
   has an account, so nobody can find out who uses FormForge.
2. Supabase emails a link to `/reset-password`.
3. The user chooses a new password. Only then is the link used up, because some email services open every link
   to check it. All other devices are signed out.

The link must be opened in the browser that asked for it, and only the newest link works.

## Setting it up in Supabase

Under **Authentication > URL Configuration**:

| Setting | Value |
|---|---|
| Site URL | `https://form-forge-eta.vercel.app` |
| Redirect URLs, add | `https://form-forge-eta.vercel.app/reset-password` |

Without the second one, the link opens the start page and the password cannot be changed.

## Limit: who gets the email

Supabase's built-in email service only sends to members of the Supabase project's team, and only 2 emails an
hour. This also affects the emails that confirm a new account. For other users, set up your own email server
under Supabase's SMTP settings. Resend can do this once you have your own domain.
