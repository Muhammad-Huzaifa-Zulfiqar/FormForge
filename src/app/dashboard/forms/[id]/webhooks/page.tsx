import { Suspense } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { after, connection } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { deliverDue, parseTarget } from '@/lib/webhooks'
import { SubmitButton } from './submit-button'

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }

const ERRORS: Record<string, string> = {
  address: 'Enter a public address that starts with https://',
  duplicate: 'This form already sends to that address.',
  limit: 'A form can have up to 3 webhooks. Remove one first.',
  save: 'The webhook could not be saved. Try again.',
}
const STATUS: Record<string, [label: string, style: string]> = {
  done: ['Delivered', 'bg-green-700'],
  failed: ['Failed', 'bg-red-600'],
  pending: ['Waiting', 'bg-gray-600'],
  running: ['Sending', 'bg-gray-600'],
}

async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  return supabase
}

const pageOf = (formId: string) => `/dashboard/forms/${encodeURIComponent(formId)}/webhooks`

// In every action below, row-level security limits the user to their own rows.
// Each ends on the plain page address, which also clears an old error message.
async function addWebhook(formId: string, formData: FormData) {
  'use server'
  const supabase = await signedIn()
  const page = pageOf(formId)
  const target = parseTarget(formData.get('target_url'))
  if (!target) redirect(`${page}?error=address`)
  const { data: same } = await supabase
    .from('webhooks').select('id').eq('form_id', formId).eq('target_url', target).limit(1)
  if (same?.length) redirect(`${page}?error=duplicate`)
  const { error } = await supabase.from('webhooks').insert({ form_id: formId, target_url: target })
  if (error) redirect(`${page}?error=${error.code === 'FF409' ? 'limit' : 'save'}`)
  redirect(page)
}

async function removeWebhook(formId: string, id: string) {
  'use server'
  const supabase = await signedIn()
  await supabase.from('webhooks').delete().eq('id', id)
  redirect(pageOf(formId))
}

async function sendAgain(formId: string, id: string) {
  'use server'
  const supabase = await signedIn()
  const { data: own } = await supabase.from('webhook_deliveries').select('id').eq('id', id).maybeSingle()
  if (own) {
    // Users cannot change deliveries themselves, so the server does it after that check.
    const db = createAdminClient()
    await db
      .from('webhook_deliveries')
      .update({ status: 'pending', attempts: 0, run_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'failed')
    after(() => deliverDue(db))
  }
  redirect(pageOf(formId))
}

async function WebhooksContent({ params, searchParams }: Props) {
  await connection()
  const { id } = await params
  const { error: problem } = await searchParams
  const supabase = await signedIn()

  const { data: form } = await supabase.from('forms').select('id, name').eq('id', id).maybeSingle()
  if (!form) notFound()

  const [hooks, deliveries] = await Promise.all([
    supabase.from('webhooks').select('id, target_url, secret').eq('form_id', id).order('created_at'),
    supabase
      .from('webhook_deliveries')
      .select('id, status, attempts, last_error, created_at, webhooks!inner(target_url, form_id)')
      .eq('webhooks.form_id', id)
      .order('created_at', { ascending: false })
      .limit(20)
      .overrideTypes<{ id: string; status: string; attempts: number; last_error: string | null; created_at: string; webhooks: { target_url: string } }[], { merge: false }>(),
  ])
  if (hooks.error) throw new Error(`Could not load webhooks: ${hooks.error.message}`)
  if (deliveries.error) throw new Error(`Could not load deliveries: ${deliveries.error.message}`)

  return (
    <main className="mx-auto w-full max-w-3xl p-6">
      <Link href={`/dashboard/forms/${id}`} className="text-sm underline">Back to submissions</Link>
      <h1 className="mt-3 text-2xl font-semibold">Webhooks for {form.name}</h1>
      <p className="mb-6 text-sm text-gray-500">
        Each new message is sent to these addresses as JSON. If one does not answer, FormForge tries
        again up to 4 times over about 45 minutes.
      </p>

      <form action={addWebhook.bind(null, id)} className="mb-2 flex flex-wrap gap-2">
        <input name="target_url" type="url" required pattern="https://.*" maxLength={2000}
          aria-label="Webhook address" placeholder="https://example.com/new-message"
          className="min-w-0 flex-1 rounded border p-2" />
        <SubmitButton busy="Adding..." className="rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Add webhook</SubmitButton>
      </form>
      {problem && <p role="alert" className="text-sm text-red-600">{ERRORS[problem] ?? ERRORS.save}</p>}

      <ul className="mt-4 flex flex-col gap-3">
        {hooks.data.map((h) => (
          <li key={h.id} className="rounded border p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="break-all">{h.target_url}</span>
              <form action={removeWebhook.bind(null, id, h.id)}><SubmitButton busy="Removing..." className="underline">Remove</SubmitButton></form>
            </div>
            <details className="mt-2 text-gray-500">
              <summary className="cursor-pointer">Signing secret</summary>
              <code className="text-xs break-all">{h.secret}</code>
            </details>
          </li>
        ))}
        {hooks.data.length === 0 && <li className="text-sm text-gray-500">No webhooks yet.</li>}
      </ul>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Recent deliveries</h2>
      <ul className="flex flex-col gap-3">
        {deliveries.data.map((d) => {
          const [label, style] = STATUS[d.status] ?? STATUS.pending
          return (
            <li key={d.id} className="rounded border p-3 text-sm">
              <div className="flex items-center justify-between gap-3 text-xs text-gray-500">
                <span>{new Date(d.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}</span>
                <span className={`rounded px-2 py-0.5 font-medium text-white ${style}`}>{label}</span>
              </div>
              <div className="mt-1 break-all">{d.webhooks.target_url}</div>
              {d.last_error && (
                <div className="mt-1 text-gray-500">
                  {d.last_error} ({d.attempts} of 5 attempts)
                </div>
              )}
              {d.status === 'failed' && (
                <form action={sendAgain.bind(null, id, d.id)} className="mt-2"><SubmitButton busy="Sending..." className="underline">Send again</SubmitButton></form>
              )}
            </li>
          )
        })}
        {deliveries.data.length === 0 && (
          <li className="text-sm text-gray-500">Nothing sent yet. Submit your form to try it.</li>
        )}
      </ul>
    </main>
  )
}

export default function WebhooksPage(props: Props) {
  return (
    <Suspense fallback={<main className="mx-auto max-w-3xl p-6 text-sm text-gray-500">Loading...</main>}>
      <WebhooksContent {...props} />
    </Suspense>
  )
}
