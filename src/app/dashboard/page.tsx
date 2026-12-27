import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { connection } from 'next/server'
import { createClient } from '@/lib/supabase/server'

async function createForm(formData: FormData) {
  'use server'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const name = String(formData.get('name') ?? '').trim()
  if (!name) return
  await supabase.from('forms').insert({ owner_id: user.id, name, notify_email: user.email })
  revalidatePath('/dashboard')
}

async function signOut() {
  'use server'
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

async function DashboardContent() {
  await connection()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login') // authentication gate

  const [{ data: forms }, { data: account }] = await Promise.all([
    supabase.from('forms').select('id, name, created_at').order('created_at', { ascending: false }),
    supabase.from('accounts').select('role, suspended').maybeSingle(), // no row = a normal account
  ])
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  return (
    <main className="mx-auto max-w-2xl p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold">My forms</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {account?.role === 'admin' && !account.suspended && <Link href="/admin" className="underline">Admin portal</Link>}
          <form action={signOut}><button className="break-all underline">Sign out ({user.email})</button></form>
        </div>
      </div>
      {account?.suspended && (
        <p role="alert" className="mb-6 rounded border border-red-600 p-3 text-sm">
          Your account is suspended, so your forms do not accept new messages. You can still read and export the ones you have.
        </p>
      )}
      <form action={createForm} className="mb-6 flex gap-2">
        <input name="name" required placeholder="New form name" className="flex-1 rounded border p-2" />
        <button className="rounded bg-black px-4 text-white">Create</button>
      </form>
      <ul className="flex flex-col gap-3">
        {(forms ?? []).map((f) => (
          <li key={f.id} className="rounded border p-3">
            <div className="flex items-center justify-between">
              <div className="font-medium">{f.name}</div>
              <Link href={`/dashboard/forms/${f.id}`} className="text-sm underline">View submissions</Link>
            </div>
            <code className="text-xs break-all">{base}/f/{f.id}</code>
          </li>
        ))}
        {(forms ?? []).length === 0 && <li className="text-sm text-gray-500">No forms yet.</li>}
      </ul>
    </main>
  )
}

export default function Dashboard() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-2xl p-6 text-sm text-gray-500">Loading...</main>}>
      <DashboardContent />
    </Suspense>
  )
}