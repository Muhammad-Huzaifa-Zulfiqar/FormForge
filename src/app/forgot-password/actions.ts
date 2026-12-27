'use server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export async function sendLink(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  if (!email) return
  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/reset-password`,
  })
  // The page says the same in every case, so nobody can find out who has an account.
  if (error) console.error('Reset email not sent:', error.code, error.status)
  redirect('/forgot-password?sent=1')
}
