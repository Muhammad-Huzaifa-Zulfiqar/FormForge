import { Suspense } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { ActionForm } from '@/components/action-form'
import { CopyButton } from '@/components/copy-button'
import { SubmitButton } from '@/components/submit-button'
import { NAME_MAX } from '@/lib/forms'
import { createClient } from '@/lib/supabase/server'
import { rename } from './actions'
import { DeleteForm } from './delete-form'

type Props = { params: Promise<{ id: string }> }

async function SettingsContent({ params }: Props) {
  await connection()
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Row-level security only returns the form if the signed-in user owns it.
  const { data: form } = await supabase.from('forms').select('id, name').eq('id', id).maybeSingle()
  if (!form) notFound()
  const { count, error } = await supabase
    .from('submissions').select('id', { count: 'exact', head: true }).eq('form_id', id)
  if (error) throw new Error(`Could not count submissions: ${error.message}`)
  const address = `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/f/${form.id}`

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <Link href={`/dashboard/forms/${id}`} className="tap text-sm underline">Back to submissions</Link>
      <h1 className="mt-3 text-2xl font-semibold break-words">Settings for {form.name}</h1>

      <ActionForm action={rename.bind(null, form.id)} className="mt-6 flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-sm">Form name
          <input key={form.name} name="name" required maxLength={NAME_MAX} defaultValue={form.name} className="w-full rounded border p-2" />
        </label>
        <SubmitButton busy="Saving..." className="rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Save</SubmitButton>
      </ActionForm>

      <h2 className="mt-8 mb-2 text-lg font-semibold">Form address</h2>
      <div className="flex items-center justify-between gap-3 rounded border p-3">
        <code className="min-w-0 text-xs break-all">{address}</code>
        <CopyButton text={address} what="Address" />
      </div>
      <p className="mt-2 text-sm text-gray-500">Use this as the <code>action</code> of the form on your website. Renaming does not change it.</p>

      <section aria-labelledby="delete" className="mt-8 rounded border border-red-600 p-4">
        <h2 id="delete" className="text-lg font-semibold">Delete this form</h2>
        <p className="mt-2 text-sm">
          This deletes the form, {count === 1 ? 'its 1 message' : `all ${count ?? 0} messages`}, attached files and webhooks.
          Your website can no longer send messages to it. This cannot be undone.
        </p>
        {Boolean(count) && (
          // A plain link: this address starts a download, so it must not be prefetched.
          <a href={`/api/forms/${form.id}/export.csv?view=all`} className="tap mt-2 text-sm underline">Export the messages first (CSV)</a>
        )}
        <DeleteForm id={form.id} name={form.name} />
      </section>
    </main>
  )
}

export default function SettingsPage(props: Props) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-3xl p-4 text-sm text-gray-500 sm:p-6">Loading...</main>}>
      <SettingsContent {...props} />
    </Suspense>
  )
}
