import { NextRequest, NextResponse } from 'next/server'
import { applyFilters, csvLines, parseFilters, parseIds, type ExportRow } from '@/lib/submissions'
import { createClient } from '@/lib/supabase/server'

const MAX_ROWS = 10_000
const BATCH = 1000 // Supabase returns at most 1000 rows at a time.

// Uses the same filters as the dashboard, or ?ids=a,b for chosen messages.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Read as the user: row-level security only returns their own forms and messages.
  const { id } = await params
  const { data: form } = await supabase.from('forms').select('name').eq('id', id).maybeSingle()
  if (!form) return NextResponse.json({ error: 'Form not found' }, { status: 404 })

  const search = req.nextUrl.searchParams
  const filters = parseFilters(Object.fromEntries(search))
  const chosen = search.get('ids')
  const ids = parseIds(chosen?.split(','))
  if (chosen !== null && !ids.length) return NextResponse.json({ error: 'No messages chosen' }, { status: 400 })

  const rows: ExportRow[] = []
  // Oldest first, so a message that arrives meanwhile cannot shift the batches.
  for (let start = 0; ; start += BATCH) {
    const all = supabase
      .from('submissions')
      .select('data, is_spam, spam_score, created_at, files(filename)')
      .eq('form_id', id)
    const { data, error } = await (chosen !== null ? all.in('id', ids) : applyFilters(all, filters))
      .order('created_at')
      .order('id')
      .range(start, start + BATCH - 1)
    if (error) {
      console.error('Export failed:', error.code, error.message)
      return NextResponse.json({ error: 'Could not export the messages' }, { status: 500 })
    }
    rows.push(...data)
    if (rows.length > MAX_ROWS) {
      return NextResponse.json({ error: `More than ${MAX_ROWS} messages. Choose a shorter period and export again.` }, { status: 413 })
    }
    if (data.length < BATCH) break
  }

  // Sent in pieces, because Vercel limits an answer sent in one piece to 4.5 MB.
  const lines = csvLines(rows.reverse())
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const { value, done } = lines.next()
      if (done) controller.close()
      else controller.enqueue(encoder.encode(value))
    },
  })
  const name = form.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase() || 'form'
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}-messages.csv"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
