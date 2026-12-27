// Search and filters for a form's messages, shared by the dashboard and the CSV export.

export const PAGE_SIZE = 25
export type View = 'inbox' | 'spam' | 'all'
export type Filters = { view: View; q: string; from: string; to: string }
type Params = Record<string, string | string[] | undefined>

const ZONE = '+05:00' // The dashboard shows Pakistan time, which has no summer time.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '')

export function parseFilters(params: Params): Filters {
  const view = first(params.view)
  return {
    view: view === 'spam' || view === 'all' ? view : 'inbox',
    q: first(params.q).trim().slice(0, 100),
    from: day(first(params.from)),
    to: day(first(params.to)),
  }
}

export function parsePage(params: Params): number {
  const page = Number(first(params.page))
  return Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1
}

// Keeps only real ids, once each, and at most one page of them.
export function parseIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return []
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)))].slice(0, PAGE_SIZE)
}

// The filters as a web address ending, without the ones that are not in use.
export function toQuery(filters: Filters, extra: Record<string, string> = {}): string {
  const used = Object.entries({ ...filters, view: filters.view === 'inbox' ? '' : filters.view, ...extra }).filter(([, v]) => v)
  return used.length ? `?${new URLSearchParams(used)}` : ''
}

// % and _ have a meaning in a search pattern. So has * in the Supabase API, where it
// cannot be escaped, so it is searched as "any one character".
const pattern = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&').replaceAll('*', '_')}%`

type Query = {
  eq(column: string, value: unknown): Query
  not(column: string, operator: string, value: unknown): Query
  gte(column: string, value: string): Query
  lt(column: string, value: string): Query
  ilike(column: string, pattern: string): Query
}

// Every word must appear somewhere in the message (sql/search.sql).
export function applyFilters<T>(query: T, { view, q, from, to }: Filters): T {
  let r = query as unknown as Query
  if (view === 'spam') r = r.eq('is_spam', true)
  if (view === 'inbox') r = r.not('is_spam', 'is', true)
  if (from) r = r.gte('created_at', new Date(`${from}T00:00:00${ZONE}`).toISOString())
  if (to) r = r.lt('created_at', new Date(Date.parse(`${to}T00:00:00${ZONE}`) + 86_400_000).toISOString())
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 5)) r = r.ilike('search_text', pattern(word))
  return r as unknown as T
}

export type ExportRow = {
  data: Record<string, unknown> | null; is_spam: boolean | null; spam_score: number | null
  created_at: string; files: { filename: string }[]
}

const show = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v))

// Excel and Sheets run text that starts like this as a formula. An apostrophe stops that.
function cell(text: string): string {
  const safe = /^\s*[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

// Yields the file line by line: one column per field name found in any message.
export function* csvLines(rows: ExportRow[]): Generator<string> {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r.data ?? {})))]
  const line = (cells: string[]) => `${cells.map(cell).join(',')}\r\n`
  yield `\ufeff${line(['Received (Pakistan time)', 'Type', 'Spam score', ...names, 'Files'])}`
  for (const r of rows) {
    const data = r.data ?? {}
    yield line([
      new Date(r.created_at).toLocaleString('sv-SE', { timeZone: 'Asia/Karachi' }),
      r.is_spam ? 'Spam' : 'Message',
      r.spam_score === null ? '' : String(r.spam_score),
      ...names.map((n) => (Object.hasOwn(data, n) ? show(data[n]) : '')),
      r.files.map((f) => f.filename).join('; '),
    ])
  }
}
