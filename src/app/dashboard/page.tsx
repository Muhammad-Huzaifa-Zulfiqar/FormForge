import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { connection } from 'next/server'
import { ActionForm } from '@/components/action-form'
import { CopyButton } from '@/components/copy-button'
import { SubmitButton } from '@/components/submit-button'
import { NAME_MAX, parseName } from '@/lib/forms'
import { FAILED, type Result } from '@/lib/result'
import { createClient } from '@/lib/supabase/server'

async function createForm(formData: FormData): Promise<Result> {
  'use server'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const name = parseName(formData.get('name'))
  if (!name) return { ok: false, text: `Enter a name of up to ${NAME_MAX} characters.` }
  const { error } = await supabase.from('forms').insert({ owner_id: user.id, name, notify_email: user.email })
  if (error) {
    console.error('Could not create a form:', error.message)
    return FAILED
  }
  refresh()
  return { ok: true, text: `${name} was created.` }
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
    <main className="mx-auto w-full max-w-2xl p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold">My forms</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {account?.role === 'admin' && !account.suspended && <Link href="/admin" className="tap underline">Admin portal</Link>}
          <form action={signOut}><button className="text-left break-all underline">Sign out ({user.email})</button></form>
        </div>
      </div>
      {account?.suspended && (
        <p role="alert" className="mb-6 rounded border border-red-600 p-3 text-sm">
          Your account is suspended, so your forms do not accept new messages. You can still read and export the ones you have.
        </p>
      )}
      <ActionForm action={createForm} clear className="mb-6 flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">New form name
          <input name="name" required maxLength={NAME_MAX} className="w-full rounded border p-2" />
        </label>
        <SubmitButton busy="Creating..." className="rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Create</SubmitButton>
      </ActionForm>
      <ul className="flex flex-col gap-3">
        {(forms ?? []).map((f) => (
          <li key={f.id} className="rounded border p-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <div className="min-w-0 font-medium break-words">{f.name}</div>
              <div className="flex gap-4 text-sm">
                <Link href={`/dashboard/forms/${f.id}`} className="tap underline">View submissions</Link>
                <Link href={`/dashboard/forms/${f.id}/settings`} className="tap underline">Settings</Link>
              </div>
            </div>
            <div className="mt-1 flex items-center justify-between gap-3">
              <code className="min-w-0 text-xs break-all">{base}/f/{f.id}</code>
              <CopyButton text={`${base}/f/${f.id}`} what="Address" />
            </div>
          </li>
        ))}
        {(forms ?? []).length === 0 && <li className="text-sm text-gray-500">No forms yet.</li>}
      </ul>
    </main>
  )
}

export default function Dashboard() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-2xl p-4 text-sm text-gray-500 sm:p-6">Loading...</main>}>
      <DashboardContent />
    </Suspense>
  )
}