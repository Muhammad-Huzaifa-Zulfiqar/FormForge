import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

async function sendLink(formData: FormData) {
  'use server'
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

async function Content({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  if ((await searchParams).sent) {
    return (
      <p role="status" className="text-sm">
        If that address has an account, a link is on its way. Open it in this browser. It can take a few minutes,
        so check your spam folder too. If nothing arrives, wait an hour before you try again.
      </p>
    )
  }
  return (
    <form action={sendLink} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">Email
        <input className="rounded border p-2" type="email" name="email" required autoComplete="email" />
      </label>
      <button className="rounded bg-black p-2 text-white dark:bg-white dark:text-black">Send me a link</button>
    </form>
  )
}

export default function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  return (
    <main className="mx-auto mt-6 w-full max-w-sm p-4 sm:mt-24 sm:p-6">
      <h1 className="mb-4 text-2xl font-semibold">Forgot password</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">Loading...</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
      <Link href="/login" className="tap mt-4 text-sm underline">Back to log in</Link>
    </main>
  )
}
