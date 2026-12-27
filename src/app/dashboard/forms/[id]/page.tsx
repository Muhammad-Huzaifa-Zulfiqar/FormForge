import { Suspense } from 'react'
import Form from 'next/form'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { SPAM_THRESHOLD } from '@/lib/spam-score'
import { PAGE_SIZE, applyFilters, parseFilters, parsePage, toQuery, type View } from '@/lib/submissions'
import { createClient } from '@/lib/supabase/server'
import { MessageList } from './message-list'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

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

async function SubmissionsContent({ params, searchParams }: Props) {
  await connection()
  const { id } = await params
  const search = await searchParams
  const filters = parseFilters(search)
  const page = parsePage(search)
  const path = `/dashboard/forms/${encodeURIComponent(id)}`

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

  const count = (view: View) =>
    applyFilters(
      supabase.from('submissions').select('id', { count: 'exact', head: true }).eq('form_id', id),
      { ...filters, view }
    )
  const [rows, inbox, spam] = await Promise.all([
    applyFilters(
      supabase
        .from('submissions')
        .select('id, data, is_spam, spam_score, spam_reasons, created_at, files(id, filename, size_bytes)')
        .eq('form_id', id),
      filters
    )
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    count('inbox'),
    count('spam'),
  ])
  const error = rows.error ?? inbox.error ?? spam.error
  if (error) throw new Error(`Could not load submissions: ${error.message}`)

  const counts = { inbox: inbox.count ?? 0, spam: spam.count ?? 0, all: (inbox.count ?? 0) + (spam.count ?? 0) }
  const total = counts[filters.view]
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (page > pages) redirect(path + toQuery(filters, { page: String(pages) }))
  const searching = Boolean(filters.q || filters.from || filters.to)
  const input = 'rounded border p-2 dark:scheme-dark'

  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <Link href="/dashboard" className="tap text-sm underline">Back to my forms</Link>
      <h1 className="mt-3 text-2xl font-semibold break-words">{form.name}</h1>
      <p className="mb-6 flex gap-4 text-sm text-gray-500">
        <Link href={`${path}/webhooks`} className="tap underline">Alerts and webhooks</Link>
        <Link href={`${path}/settings`} className="tap underline">Settings</Link>
      </p>

      <nav aria-label="Message folders" className="mb-4 flex gap-4 border-b text-sm">
        {([['inbox', 'Inbox'], ['spam', 'Spam'], ['all', 'All']] as const).map(([view, label]) => (
          <Link key={view} href={path + toQuery({ ...filters, view })} aria-current={view === filters.view ? 'page' : undefined}
            className={'-mb-px border-b-2 pb-2 ' + (view === filters.view ? 'border-current font-medium' : 'border-transparent text-gray-500')}>
            {label} {counts[view]}
          </Link>
        ))}
      </nav>

      {/* The key gives the inputs their new values when the filters change through a link. */}
      <Form key={toQuery(filters)} action={path} className="mb-4 grid grid-cols-2 items-end gap-3 text-sm sm:flex">
        {filters.view !== 'inbox' && <input type="hidden" name="view" value={filters.view} />}
        <label className="col-span-2 flex min-w-48 flex-1 flex-col gap-1">Search
          <input type="search" name="q" defaultValue={filters.q} maxLength={100} placeholder="Name, email or words" className={input} />
        </label>
        <label className="flex min-w-0 flex-col gap-1">From
          <input type="date" name="from" defaultValue={filters.from} className={input} />
        </label>
        <label className="flex min-w-0 flex-col gap-1">To
          <input type="date" name="to" defaultValue={filters.to} className={input} />
        </label>
        <button className="col-span-2 rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Search</button>
      </Form>
      <p className="mb-4 flex flex-wrap gap-x-4 text-sm text-gray-500">
        {searching && <Link href={path + toQuery({ view: filters.view, q: '', from: '', to: '' })} className="tap underline">Clear search</Link>}
        {total > 0 && (
          // A plain link: this address starts a download, so it must not be prefetched.
          <a href={`/api/forms/${encodeURIComponent(id)}/export.csv${toQuery(filters)}`} className="tap underline">
            Export {total === 1 ? '1 message' : `${total} messages`} (CSV)
          </a>
        )}
      </p>

      {rows.data!.length === 0 && (
        <p className="text-sm text-gray-500">
          {searching ? 'No messages match your search.'
            : filters.view === 'spam' ? 'No spam.'
            : 'No messages yet. Send one from your form page and refresh.'}
        </p>
      )}
      {rows.data!.length > 0 && (
        <MessageList
          exportPath={`/api/forms/${encodeURIComponent(id)}/export.csv`}
          messages={rows.data!.map((r) => {
            const fields = Object.entries((r.data ?? {}) as Record<string, unknown>)
            return {
              id: r.id,
              spam: Boolean(r.is_spam),
              content: (
                <>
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
                    <div key={key} className="text-sm break-words">
                      <span className="font-medium">{key}:</span> {show(value)}
                    </div>
                  ))}
                  {r.files.length > 0 && (
                    <ul className="mt-2 flex flex-col gap-1 text-sm">
                      {r.files.map((f) => (
                        <li key={f.id}>
                          {/* A plain link, for the same reason as the export. */}
                          <a href={`/api/files/${f.id}`} className="tap break-all underline">{f.filename}</a>{' '}
                          <span className="text-xs text-gray-500">{size(f.size_bytes)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.is_spam && <p className="mt-2 text-xs text-gray-500">{why(r.spam_score, r.spam_reasons)}</p>}
                </>
              ),
            }
          })}
        />
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={path + toQuery(filters, { page: String(page - 1) })} className="underline">Newer</Link> : <span />}
          <span className="text-gray-500">Page {page} of {pages}</span>
          {page < pages ? <Link href={path + toQuery(filters, { page: String(page + 1) })} className="underline">Older</Link> : <span />}
        </nav>
      )}
    </main>
  )
}

export default function SubmissionsPage(props: Props) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-3xl p-4 text-sm text-gray-500 sm:p-6">Loading...</main>}>
      <SubmissionsContent {...props} />
    </Suspense>
  )
}
