import { Suspense } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { ActionForm } from '@/components/action-form'
import { SubmitButton } from '@/components/submit-button'
import { createClient } from '@/lib/supabase/server'
import { addWebhook, removeWebhook, sendAgain, setEmailAlerts } from './actions'

type Props = { params: Promise<{ id: string }> }

const STATUS: Record<string, [label: string, style: string]> = {
  done: ['Delivered', 'bg-green-700'],
  failed: ['Failed', 'bg-red-600'],
  pending: ['Waiting', 'bg-gray-600'],
  running: ['Sending', 'bg-gray-600'],
}

async function WebhooksContent({ params }: Props) {
  await connection()
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: form } = await supabase.from('forms').select('id, name, notify_email').eq('id', id).maybeSingle()
  if (!form) notFound()

  const [alerts, hooks, deliveries] = await Promise.all([
    supabase
      .from('email_alerts')
      .select('status, attempts, last_error, submissions!inner(form_id)')
      .eq('submissions.form_id', id)
      .order('created_at', { ascending: false })
      .limit(1),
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

  if (alerts.error) throw new Error(`Could not load email alerts: ${alerts.error.message}`)
  const alertsOn = Boolean(user.email) && form.notify_email?.toLowerCase() === user.email?.toLowerCase()
  const lastAlert = alerts.data[0]

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <Link href={`/dashboard/forms/${id}`} className="tap text-sm underline">Back to submissions</Link>
      <h1 className="mt-3 text-2xl font-semibold break-words">Alerts and webhooks for {form.name}</h1>

      <h2 className="mt-6 mb-3 text-lg font-semibold">Email alerts</h2>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
        <span className="break-all">
          {alertsOn ? `On. New messages are emailed to ${user.email}.` : 'Off. You are not emailed about new messages.'}
        </span>
        <ActionForm action={setEmailAlerts.bind(null, id, !alertsOn)}>
          <SubmitButton busy="Saving..." className="underline">{alertsOn ? 'Turn off' : 'Turn on'}</SubmitButton>
        </ActionForm>
      </div>
      {lastAlert?.last_error && (
        <p className="mt-2 text-sm text-gray-500">
          Last email {lastAlert.status === 'failed' ? 'failed' : 'is waiting'}: {lastAlert.last_error} ({lastAlert.attempts} of 5 attempts)
        </p>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Webhooks</h2>
      <p className="mb-3 text-sm text-gray-500">
        Each new message is sent to these addresses as JSON. If one does not answer, FormForge tries
        again up to 4 times over about 45 minutes.
      </p>

      <ActionForm action={addWebhook.bind(null, id)} clear className="mb-2 flex flex-wrap gap-2">
        <input name="target_url" type="url" required pattern="https://.*" maxLength={2000}
          aria-label="Webhook address" placeholder="https://example.com/new-message"
          className="min-w-0 flex-1 basis-56 rounded border p-2" />
        <SubmitButton busy="Adding..." className="rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Add webhook</SubmitButton>
      </ActionForm>

      <ul className="mt-4 flex flex-col gap-3">
        {hooks.data.map((h) => (
          <li key={h.id} className="rounded border p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-all">{h.target_url}</span>
              <ActionForm action={removeWebhook.bind(null, h.id)}><SubmitButton busy="Removing..." className="underline">Remove</SubmitButton></ActionForm>
            </div>
            <details className="mt-2 text-gray-500">
              <summary className="cursor-pointer">Signing secret</summary>
              <code className="text-xs break-all">{h.secret}</code>
            </details>
          </li>
        ))}
        {hooks.data.length === 0 && <li className="text-sm text-gray-500">No webhooks yet.</li>}
      </ul>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Recent webhook deliveries</h2>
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
                <ActionForm action={sendAgain.bind(null, d.id)} className="mt-2"><SubmitButton busy="Sending..." className="underline">Send again</SubmitButton></ActionForm>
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
    <Suspense fallback={<main className="mx-auto w-full max-w-3xl p-4 text-sm text-gray-500 sm:p-6">Loading...</main>}>
      <WebhooksContent {...props} />
    </Suspense>
  )
}
