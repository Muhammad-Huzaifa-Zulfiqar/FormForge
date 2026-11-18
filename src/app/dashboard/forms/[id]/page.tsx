import { Suspense } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { createClient } from '@/lib/supabase/server'

function show(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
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

  const { data: rows } = await supabase
    .from('submissions')
    .select('id, data, is_spam, created_at')
    .eq('form_id', id)
    .order('created_at', { ascending: false })
    .limit(100)

  const list = rows ?? []
  const spamCount = list.filter((r) => r.is_spam).length

  return (
    <main className="mx-auto max-w-3xl p-6">
      <Link href="/dashboard" className="text-sm underline">Back to my forms</Link>
      <h1 className="mt-3 text-2xl font-semibold">{form.name}</h1>
      <p className="mb-6 text-sm text-gray-500">
        {list.length} submission{list.length === 1 ? '' : 's'}, {spamCount} flagged as spam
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
              {fields.length === 0 && <div className="text-sm text-gray-500">No fields.</div>}
              {fields.map(([key, value]) => (
                <div key={key} className="text-sm">
                  <span className="font-medium">{key}:</span> {show(value)}
                </div>
              ))}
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