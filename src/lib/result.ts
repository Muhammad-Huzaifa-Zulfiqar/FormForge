// What a server action tells the user. The page shows it as a toast.
export type Result = { ok: boolean; text: string }
export const FAILED: Result = { ok: false, text: 'That did not work. Try again.' }
