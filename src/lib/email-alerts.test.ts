import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendDueAlerts, sendEmail, writeAlert, type Alert } from './email-alerts'

const alert = (over: Partial<Alert> = {}): Alert => ({
  alert_id: 'a1', attempt: 1, recipient: 'owner@example.com', form_id: 'f1', form_name: 'Contact',
  submitted_at: '2026-12-27T00:00:00Z', data: { name: 'Zoë', tags: ['a', 'b'] }, filenames: [], ...over,
})

describe('writeAlert', () => {
  it('shows the fields, files and links', () => {
    const { subject, text } = writeAlert(alert({ filenames: ['cv.pdf'] }), 'https://ff.example')
    expect(subject).toBe('New message: Contact')
    expect(text).toContain('name: Zoë\ntags: ["a","b"]')
    expect(text).toContain('Files: cv.pdf')
    expect(text).toContain('https://ff.example/dashboard/forms/f1/webhooks')
  })
  it('keeps the subject on one line and the text short', () => {
    const { subject, text } = writeAlert(alert({ form_name: 'A\r\nBcc: x@example.com', data: { m: 'x'.repeat(50_000) } }), '')
    expect(subject).toBe('New message: A Bcc: x@example.com')
    expect(text.length).toBeLessThan(21_000)
    expect(text).toContain('shortened')
  })
  it('copes with a message that has no fields', () => {
    expect(writeAlert(alert({ data: null }), '').text).toContain('(no fields)')
  })
})

describe('sendEmail', () => {
  const mail = { subject: 'Hi', text: 'Hello' }
  const answer = (status: number, body: object = {}) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
  beforeEach(() => { vi.stubEnv('RESEND_API_KEY', 'test-key'); vi.stubEnv('EMAIL_FROM', ''); vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  it('sends to one person with a key that stops repeats', async () => {
    answer(200, { id: 'x' })
    await sendEmail('owner@example.com', mail, 'a1')
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer test-key', 'Idempotency-Key': 'a1' })
    expect(JSON.parse(String(init!.body))).toEqual({ from: 'FormForge <onboarding@resend.dev>', to: ['owner@example.com'], ...mail })
  })
  it('explains what went wrong without repeating what the service said', async () => {
    for (const [status, message, expected] of [
      [401, 'secret detail', /did not accept its key/],
      [403, 'You can only send testing emails to your own email address (x@y.z)', /Until a domain is set up/],
      [403, 'The domain is not verified', /sender address/],
      [429, '', /limit/],
      [500, 'secret detail', /answered 500/],
    ] as const) {
      answer(status, { name: 'n', message })
      await expect(sendEmail('o@example.com', mail, 'k')).rejects.toThrow(expected)
    }
  })
  it('does nothing without a key', async () => {
    answer(200)
    vi.stubEnv('RESEND_API_KEY', '')
    await expect(sendEmail('o@example.com', mail, 'k')).rejects.toThrow('not set up')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('sendDueAlerts', () => {
  const fakeDb = (batches: Alert[][]) => {
    const finished: object[] = []
    const rpc = async (name: string, args: object) => {
      if (name === 'claim_email_alerts') return { data: batches.shift() ?? [], error: null }
      finished.push(args)
      return { error: null }
    }
    return { db: { rpc } as unknown as SupabaseClient, finished }
  }
  it('records success and failure for each alert', async () => {
    const { db, finished } = fakeDb([[alert(), alert({ alert_id: 'a2', attempt: 3 })]])
    const send = vi.fn(async (_to: string, _mail: object, key: string) => { if (key === 'a2') throw new Error('nope') })
    expect(await sendDueAlerts(db, send)).toBe(2)
    expect(send.mock.calls[0][0]).toBe('owner@example.com')
    expect(finished).toEqual([
      { p_alert_id: 'a1', p_attempt: 1, p_error: null },
      { p_alert_id: 'a2', p_attempt: 3, p_error: 'nope' },
    ])
  })
  it('stops quietly when the database refuses', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = { rpc: async () => ({ data: null, error: { code: 'X', message: 'no' } }) } as unknown as SupabaseClient
    expect(await sendDueAlerts(db)).toBe(0)
    log.mockRestore()
  })
})
