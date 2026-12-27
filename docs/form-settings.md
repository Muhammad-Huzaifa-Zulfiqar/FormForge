# Form settings, toasts and phone layout

## Form settings

Open them from the dashboard, or from the page of a form, under **Settings**.

- **Rename:** a name has 1 to 100 characters, and extra spaces are removed. The form address stays the same,
  so nothing on the website has to change.
- **Copy** puts the form address on the clipboard.
- **Delete** removes the form with its messages, attached files, webhooks and their history. **It cannot be undone.**
  The user has to type the form's name first. The server checks that name again.

### How a delete works

1. The server notes where the attached files are stored (`src/lib/forms.ts`).
2. It deletes the form with the rights of the signed-in user. Row-level security only lets owners do this.
3. The database deletes everything that belongs to the form in the same step (`on delete cascade`).
4. The server removes the stored files. This comes last, so a failed delete never leaves messages without files.

If step 4 fails, the form is gone but files stay behind in the private storage. The server log says so.
The same can happen to a file that arrives at the very moment of the delete.

The API does the same through `PATCH` and `DELETE /api/forms/{id}`. It does not ask for the name.

## Toasts

A toast is the short message at the bottom of the screen after a change (`src/components/toaster.tsx`).

- Success disappears after 6 seconds. A problem stays until it is closed.
- Only the newest is shown, so an old problem never stands next to a later success.
- Screen readers announce it, and the keyboard focus stays where it was.
- After a problem, a form keeps what the user typed.

Login and password pages show problems next to the form instead, because the user has to correct something there.

## Phones

- Every page fits a screen 320 pixels wide, without scrolling sideways.
- Buttons and separate links are at least 44 pixels high.
- Text in input fields is 16 pixels, because iPhones zoom in on smaller text.

These rules are in `src/app/globals.css`. They apply to narrow windows and to touch screens.
