'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PASSWORD_MIN } from '@/lib/password'
import { createClient } from '@/lib/supabase/client'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setBusy(true)
    const supabase = createClient()
    const { data, error } =
      mode === 'login'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password })
    setBusy(false)
    if (error) return setMsg(error.message)
    // Supabase returns no session until the new address is confirmed.
    if (!data.session) return setMsg('Check your email to confirm your address, then log in.')
    router.push('/dashboard')
    router.refresh()
  }

  return (
    <main className="mx-auto mt-6 w-full max-w-sm p-4 sm:mt-24 sm:p-6">
      <h1 className="mb-4 text-2xl font-semibold">
        {mode === 'login' ? 'Log in' : 'Create account'}
      </h1>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">Email
          <input className="rounded border p-2" type="email" required autoComplete="email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">{mode === 'login' ? 'Password' : `Password (min ${PASSWORD_MIN} chars)`}
          <input className="rounded border p-2" type="password" required minLength={mode === 'login' ? undefined : PASSWORD_MIN}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button disabled={busy} className="rounded bg-black p-2 text-white disabled:opacity-50 dark:bg-white dark:text-black">
          {busy ? 'One moment...' : mode === 'login' ? 'Log in' : 'Sign up'}
        </button>
      </form>
      {msg && <p role="status" className="mt-3 text-sm text-red-600">{msg}</p>}
      <button className="mt-4 block text-sm underline"
        onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'Need an account? Sign up' : 'Have an account? Log in'}
      </button>
      {mode === 'login' && <Link href="/forgot-password" className="tap mt-2 text-sm underline">Forgot password?</Link>}
    </main>
  )
}
