import { randomUUID } from 'crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendDueAlerts } from '@/lib/email-alerts'
import { UPLOAD_BUCKET, readUploads, type Upload } from '@/lib/files'
import { hostnameOf, safeRedirect } from '@/lib/redirect'
import { HONEYPOT_FIELD, isHoneypotTripped, hashIp, verifyRecaptcha } from '@/lib/spam'
import { SPAM_THRESHOLD, TRAP_REASON, scoreMessage } from '@/lib/spam-score'
import { deliverDue } from '@/lib/webhooks'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: CORS })

const MAX_TEXT = 100_000 // characters

type Db = ReturnType<typeof createAdminClient>
type StoredFile = { storage_path: string; size_bytes: number; field: string; filename: string; mime: string }

async function discard(db: Db, files: StoredFile[]) {
  if (!files.length) return
  const { error } = await db.storage.from(UPLOAD_BUCKET).remove(files.map((f) => f.storage_path))
  if (error) console.error('Could not remove unused uploads:', error.message)
}

// Returns null when any file could not be stored; the others are then removed.
async function store(db: Db, folder: string, uploads: Upload[]): Promise<StoredFile[] | null> {
  const files: StoredFile[] = []
  for (const [i, { bytes, field, filename, mime }] of uploads.entries()) {
    const storage_path = `${folder}/${i}`
    const { error } = await db.storage.from(UPLOAD_BUCKET).upload(storage_path, bytes, { contentType: mime })
    if (error) {
      console.error('Upload failed:', error.message)
      await discard(db, files)
      return null
    }
    files.push({ storage_path, size_bytes: bytes.length, field, filename, mime })
  }
  return files
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const db = createAdminClient()

  // 1. Find the form
  const { data: form } = await db
    .from('forms')
    .select('id, recaptcha_on, allowed_domain')
    .eq('id', id)
    .single()
  if (!form) return json({ error: 'Form not found' }, 404)

  // 2. Optional domain allow-list
  const source = req.headers.get('origin') ?? req.headers.get('referer')
  if (form.allowed_domain && hostnameOf(source) !== form.allowed_domain) {
    return json({ error: 'Domain not allowed' }, 403)
  }

  // 3. Parse body (HTML form-encoded or JSON)
  let body: Record<string, unknown> = {}
  let attached: [string, File][] = []
  try {
    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      body = await req.json()
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    } else {
      const fd = await req.formData()
      body = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'))
      attached = [...fd.entries()].filter((e): e is [string, File] => typeof e[1] !== 'string')
    }
  } catch {
    return json({ error: 'Invalid body' }, 400)
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown'
  const ipHash = hashIp(ip)

  const data = { ...body }
  for (const k of [HONEYPOT_FIELD, 'g-recaptcha-response', '_redirect']) delete data[k]

  // One message is a few kilobytes. Without a limit, spam could fill the database.
  if (JSON.stringify(data).length > MAX_TEXT) return json({ error: 'The message is too long' }, 413)

  // 4. Rate limit: max 5 per minute per IP per form
  const since = new Date(Date.now() - 60_000).toISOString()
  const { count: recent } = await db
    .from('submissions')
    .select('id', { count: 'exact', head: true })
    .eq('form_id', id)
    .eq('ip_hash', ipHash)
    .gte('created_at', since)
  const trapped = isHoneypotTripped(body)
  if ((recent ?? 0) >= 5) return trapped ? json({ ok: true }) : json({ error: 'Too many submissions' }, 429)

  // 5. reCAPTCHA (only if the owner turned it on). It comes before the honeypot,
  // or a bot could skip it by filling in the hidden field.
  if (form.recaptcha_on && !(await verifyRecaptcha(body['g-recaptcha-response']))) {
    return json({ error: 'reCAPTCHA failed' }, 400)
  }

  // 6. Honeypot: save as spam, but reply "ok" so bots don't adapt
  if (trapped) {
    await db.from('submissions').insert({
      form_id: id, data, is_spam: true, ip_hash: ipHash, spam_score: 100, spam_reasons: [TRAP_REASON],
    })
    return json({ ok: true })
  }

  // 7. Check attached files and store them. Trapped bots never get this far.
  const read = await readUploads(attached)
  if ('error' in read) return json({ error: read.error }, read.status)
  const submissionId = randomUUID()
  const files = await store(db, `${id}/${submissionId}`, read.uploads)
  if (!files) return json({ error: 'Could not save the files' }, 500)

  // 8. Score the message. Likely spam is kept, with its files, because the owner
  // can move it back. The sender gets the same answer either way.
  const { score, reasons } = scoreMessage(data, req.headers.get('user-agent'))
  const isSpam = score >= SPAM_THRESHOLD

  // 9. Check the monthly quota and save, as one step in the database, so
  // parallel submissions cannot all slip past the limit (sql/spam-scoring.sql)
  const { data: saved, error } = await db.rpc('save_submission', {
    p_form_id: id,
    p_data: data,
    p_ip_hash: ipHash,
    p_submission_id: submissionId,
    p_files: files,
    p_is_spam: isSpam,
    p_spam_score: score,
    p_spam_reasons: reasons,
  })
  // Remove the files only when the database said no. With a lost connection (no
  // error code) the message may have been saved, and it would lose its files.
  if (error ? error.code : !saved) await discard(db, files)
  if (error?.code === 'FF403') return json({ error: 'This form is not accepting messages' }, 403)
  if (error?.code === 'FF507') return json({ error: 'This form has no file storage left' }, 507)
  if (error) {
    console.error('save_submission failed:', error.code, error.message)
    return json({ error: 'Could not save submission' }, 500)
  }
  if (!saved) return json({ error: 'Monthly quota reached' }, 402)

  // The database queued any webhooks and email alerts with the message. Send them
  // once the visitor has an answer. Spam queues nothing.
  if (!isSpam) after(() => Promise.all([deliverDue(db), sendDueAlerts(db)]))

  // 10. Redirect back to the site if requested, else JSON
  const redirectTo = safeRedirect(body._redirect, form.allowed_domain, source)
  if (redirectTo) return NextResponse.redirect(redirectTo, 303)
  return json({ ok: true })
}
