import type { SupabaseClient } from '@supabase/supabase-js'

export type Alert = {
  alert_id: string; attempt: number; recipient: string; form_id: string; form_name: string
  submitted_at: string; data: Record<string, unknown> | null; filenames: string[]
}

const MAX_TEXT = 20_000
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '')

// Plain text only, so nothing a visitor typed can run or hide in the email.
export function writeAlert(a: Alert, appUrl: string): { subject: string; text: string } {
  const name = a.form_name.replace(/\s+/g, ' ').trim().slice(0, 150)
  const fields = Object.entries(a.data ?? {}).map(([k, v]) => `${k}: ${show(v)}`).join('\n')
  const page = `${appUrl}/dashboard/forms/${a.form_id}`
  return {
    subject: `New message: ${name}`,
    text: [
      `Your form "${name}" received a message.`,
      fields.length > MAX_TEXT ? `${fields.slice(0, MAX_TEXT)}\n(shortened, see the full message in your dashboard)` : fields || '(no fields)',
      a.filenames.length ? `Files: ${a.filenames.join(', ')}` : '',
      `Open it: ${page}`,
      `--\nA visitor to your website wrote this message, so be careful with links in it.\nTurn these emails off: ${page}/webhooks`,
    ].filter(Boolean).join('\n\n'),
  }
}

// Sends one email through Resend. Throws an error the form owner can understand.
export async function sendEmail(to: string, mail: { subject: string; text: string }, key: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) throw new Error('Email is not set up on this site yet')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key, // Resend drops repeats, so a retry cannot arrive twice.
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM || 'FormForge <onboarding@resend.dev>', to: [to], ...mail }),
  })
  if (res.ok) return
  const { name, message } = await res.json().catch(() => ({}))
  console.error('Resend refused an email:', res.status, name)
  if (res.status === 401) throw new Error('The email service did not accept its key')
  if (res.status === 403 && /testing emails/i.test(String(message))) {
    throw new Error('Until a domain is set up, emails only reach the address of the Resend account')
  }
  if (res.status === 403) throw new Error('The email service does not accept the sender address')
  if (res.status === 429) throw new Error('The email limit was reached')
  throw new Error(`The email service answered ${res.status}`)
}

const BATCH = 10 // Resend allows 10 requests per second.

// Sends everything that is due. Safe to run in several places at once, because
// the database hands each alert to one caller only (sql/email-alerts.sql).
export async function sendDueAlerts(db: SupabaseClient, send = sendEmail): Promise<number> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  let sent = 0
  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc('claim_email_alerts', { p_limit: BATCH })
    if (error) {
      console.error('claim_email_alerts failed:', error.code, error.message)
      return sent
    }
    const due = (data ?? []) as Alert[]
    await Promise.all(due.map(async (a) => {
      let problem: string | null = null
      try {
        await send(a.recipient, writeAlert(a, appUrl), a.alert_id)
      } catch (e) {
        problem = e instanceof Error ? e.message : 'Could not send'
        if (e instanceof Error && e.name === 'TimeoutError') problem = 'The email service did not answer in time'
      }
      const { error } = await db.rpc('finish_email_alert', { p_alert_id: a.alert_id, p_attempt: a.attempt, p_error: problem })
      if (error) console.error('finish_email_alert failed:', error.code, error.message)
    }))
    sent += due.length
    if (due.length < BATCH) break
  }
  return sent
}
