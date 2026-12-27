import { Suspense } from 'react'
import { refresh } from 'next/cache'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { after, connection } from 'next/server'
import { SPAM_THRESHOLD } from '@/lib/spam-score'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { deliverDue } from '@/lib/webhooks'
import { SubmitButton } from './submit-button'

function show(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function why(score: number | null, reasons: string[]): string {
  if (score === null || score < SPAM_THRESHOLD) return 'You marked this as spam.'
  return `Spam score ${score} of 100: ${reasons.join('. ')}.`
}

async function setSpam(id: string, spam: boolean) {
  'use server'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  // Row-level security finds the message only if the user owns its form. Users cannot
  // change messages themselves, so the server does it after that check.
  const { data: own } = await supabase.from('submissions').select('id').eq('id', id).maybeSingle()
  if (own) {
    const db = createAdminClient()
    const { error } = await db.from('submissions').update({ is_spam: spam }).eq('id', id)
    if (error) throw new Error(`Could not move the message: ${error.message}`)
    // The database queued the webhooks this message missed (sql/spam-scoring.sql).
    if (!spam) after(() => deliverDue(db))
  }
  refresh()
}

async function SubmissionsContent({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  const { id } = await params

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login') // authentication gate

  // Row-level security means this only returns the form if the signed-in user owns it.
  const { data: form } = await supabase
    .from('forms')
    .select('id, name')
    .eq('id', id)
    .maybeSingle()
  if (!form) notFound()

  const { data: rows, error } = await supabase
    .from('submissions')
    .select('id, data, is_spam, spam_score, spam_reasons, created_at, files(id, filename, size_bytes)')
    .eq('form_id', id)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) throw new Error(`Could not load submissions: ${error.message}`)
  const list = rows ?? []
  const spamCount = list.filter((r) => r.is_spam).length

  return (
    <main className="mx-auto max-w-3xl p-6">
      <Link href="/dashboard" className="text-sm underline">Back to my forms</Link>
      <h1 className="mt-3 text-2xl font-semibold">{form.name}</h1>
      <p className="mb-6 text-sm text-gray-500">
        {list.length} submission{list.length === 1 ? '' : 's'}, {spamCount} flagged as spam.{' '}
        <Link href={`/dashboard/forms/${id}/webhooks`} className="underline">Alerts and webhooks</Link>
      </p>

      <ul className="flex flex-col gap-3">
        {list.map((r) => {
          const fields = Object.entries((r.data ?? {}) as Record<string, unknown>)
          return (
            <li
              key={r.id}
              className={'rounded border p-3 ' + (r.is_spam ? 'border-red-500' : '')}
            >
              <div className="mb-2 flex items-center justify-between text-xs text-gray-500">
                <span>{new Date(r.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}</span>
                {r.is_spam ? (
                  <span className="rounded bg-red-600 px-2 py-0.5 font-medium text-white">Spam</span>
                ) : (
                  <span className="rounded bg-green-700 px-2 py-0.5 font-medium text-white">Message</span>
                )}
              </div>
              {fields.length === 0 && r.files.length === 0 && <div className="text-sm text-gray-500">No fields.</div>}
              {fields.map(([key, value]) => (
                <div key={key} className="text-sm">
                  <span className="font-medium">{key}:</span> {show(value)}
                </div>
              ))}
              {r.files.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {r.files.map((f) => (
                    <li key={f.id}>
                      {/* A plain link: this address starts a download, so it must not be prefetched. */}
                      <a href={`/api/files/${f.id}`} className="break-all underline">{f.filename}</a>{' '}
                      <span className="text-xs text-gray-500">{size(f.size_bytes)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex items-end justify-between gap-3 text-xs text-gray-500">
                <span>{r.is_spam && why(r.spam_score, r.spam_reasons)}</span>
                <form action={setSpam.bind(null, r.id, !r.is_spam)} className="shrink-0">
                  <SubmitButton busy="Moving..." className="underline">{r.is_spam ? 'Not spam' : 'Mark as spam'}</SubmitButton>
                </form>
              </div>
            </li>
          )
        })}
        {list.length === 0 && (
          <li className="text-sm text-gray-500">
            No submissions yet. Send one from your form page and refresh.
          </li>
        )}
      </ul>
    </main>
  )
}

export default function SubmissionsPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="mx-auto max-w-3xl p-6 text-sm text-gray-500">Loading...</main>}>
      <SubmissionsContent params={params} />
    </Suspense>
  )
}