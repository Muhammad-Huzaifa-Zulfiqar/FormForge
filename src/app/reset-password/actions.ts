'use server'
import { redirect } from 'next/navigation'
import { PASSWORD_MIN } from '@/lib/password'
import { createClient } from '@/lib/supabase/server'

export type ResetState = { error: string; linkUsed: boolean }

const MESSAGES: Record<string, string> = {
  same_password: 'Choose a password that is different from your old one.',
  weak_password: 'Choose a stronger password.',
}

// The link is only used up here, not when the page opens, because some email
// services open every link to check it.
export async function setPassword(before: ResetState, formData: FormData): Promise<ResetState> {
  const text = (name: string) => String(formData.get(name) ?? '')
  const password = text('password')
  if (password.length < PASSWORD_MIN) return { ...before, error: `Use at least ${PASSWORD_MIN} characters.` }
  if (password !== text('repeat')) return { ...before, error: 'The two passwords are not the same.' }

  const supabase = await createClient()
  const code = text('code')
  const token_hash = text('token_hash')
  if (code || token_hash) {
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ type: 'recovery', token_hash })
    // Stop here even if someone is signed in, or their password would change instead.
    if (error) {
      return { ...before, error: 'This link has expired, was already used, or was opened in a different browser. Ask for a new one.' }
    }
  }
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ...before, error: 'This link has expired. Ask for a new one.' }

  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    console.error('Password not changed:', error.code)
    return { linkUsed: true, error: MESSAGES[error.code ?? ''] ?? 'The password could not be changed. Try again.' }
  }
  // Whoever knew the old password is signed out everywhere else.
  await supabase.auth.signOut({ scope: 'others' })
  redirect('/dashboard')
}
