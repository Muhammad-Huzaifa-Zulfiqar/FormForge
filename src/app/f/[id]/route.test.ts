import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  form: null as null | { id: string; recaptcha_on: boolean; allowed_domain: string | null },
  recent: 0,
  rpc: { data: true as boolean | null, error: null as null | { code: string; message: string } },
  spam: [] as Record<string, unknown>[],
  saved: [] as Record<string, unknown>[],
  bucket: new Map<string, string>(),
  failUploadAt: -1,
  after: [] as (() => unknown)[],
}))

// Collects work meant for after the response instead of running it.
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: () => unknown) => { state.after.push(task) },
}))

// Stands in for the database, so these tests need no Supabase project.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) =>
      table === 'forms'
        ? { select: () => ({ eq: () => ({ single: async () => ({ data: state.form }) }) }) }
        : {
            insert: async (row: Record<string, unknown>) => { state.spam.push(row); return {} },
            select: () => ({ eq: () => ({ eq: () => ({ gte: async () => ({ count: state.recent }) }) }) }),
          },
    storage: {
      from: () => ({
        upload: async (path: string, _bytes: Uint8Array, opts: { contentType: string }) => {
          if (path.endsWith(`/${state.failUploadAt}`)) return { error: { message: 'down' } }
          state.bucket.set(path, opts.contentType)
          return { error: null }
        },
        remove: async (paths: string[]) => { paths.forEach((p) => state.bucket.delete(p)); return { error: null } },
      }),
    },
    rpc: async (_name: string, args: Record<string, unknown>) => { state.saved.push(args); return state.rpc },
  }),
}))

import { POST } from './route'

const send = (body: string, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest('https://formforge.test/f/form-1', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    }),
    { params: Promise.resolve({ id: 'form-1' }) }
  )

beforeEach(() => {
  state.form = { id: 'form-1', recaptcha_on: false, allowed_domain: null }
  state.recent = 0
  state.rpc = { data: true, error: null }
  state.spam = []
  state.saved = []
  state.bucket.clear()
  state.failUploadAt = -1
  state.after = []
})

describe('POST /f/{id}', () => {
  it('saves a message without the reserved fields', async () => {
    const res = await send('email=a%40b.example&_gotcha=&_redirect=x')
    expect(res.status).toBe(200)
    expect(state.saved[0]).toMatchObject({ p_form_id: 'form-1', p_data: { email: 'a@b.example' } })
    expect(state.after).toHaveLength(1) // webhooks go out after the answer
  })
  it('redirects to the sending site only', async () => {
    const origin = { origin: 'https://a.example' }
    const ok = await send('_redirect=https://a.example/thanks', origin)
    expect([ok.status, ok.headers.get('location')]).toEqual([303, 'https://a.example/thanks'])
    const bad = await send('_redirect=https://evil.example/', origin)
    expect([bad.status, bad.headers.get('location')]).toEqual([200, null])
  })
  it('enforces the allowed domain', async () => {
    state.form!.allowed_domain = 'a.example'
    expect((await send('x=1')).status).toBe(403)
    expect((await send('x=1', { origin: 'https://evil.example' })).status).toBe(403)
    expect((await send('x=1', { origin: 'https://a.example' })).status).toBe(200)
  })
  it('stores honeypot hits as spam but still answers ok', async () => {
    expect((await send('x=1&_gotcha=bot')).status).toBe(200)
    expect(state.spam[0]).toMatchObject({ is_spam: true, data: { x: '1' }, spam_score: 100, spam_reasons: ['The hidden trap field was filled in'] })
    expect(state.saved).toHaveLength(0)
    expect(state.after).toHaveLength(0)
  })
  it('saves likely spam with its reasons, sends nothing and tells the sender nothing', async () => {
    const ok = await send('message=hello')
    const spam = await send('message=casino+payday+loan')
    expect([spam.status, await spam.json()]).toEqual([ok.status, await ok.json()])
    expect(state.saved.map((s) => s.p_is_spam)).toEqual([false, true])
    expect(state.saved[1].p_spam_score).toBeGreaterThanOrEqual(50)
    expect(state.saved[1].p_spam_reasons).toContain('Common spam phrases: casino, payday loan')
    expect(state.after).toHaveLength(1) // only the normal message
  })
  it('reports unknown forms, rate limit, quota and database errors', async () => {
    state.recent = 5
    expect((await send('x=1')).status).toBe(429)
    state.recent = 0
    state.rpc = { data: false, error: null }
    expect((await send('x=1')).status).toBe(402)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpc = { data: null, error: { code: 'X', message: 'secret detail' } }
    const res = await send('x=1')
    expect([res.status, await res.json()]).toEqual([500, { error: 'Could not save submission' }])
    log.mockRestore()
    state.form = null
    expect((await send('x=1')).status).toBe(404)
  })
  it('stops saving trapped bots that keep sending, without telling them', async () => {
    state.recent = 5
    expect((await send('x=1&_gotcha=bot')).status).toBe(200)
    expect(state.spam).toEqual([])
  })
  it('refuses a message that is far too long, trapped or not', async () => {
    for (const extra of ['', '&_gotcha=bot']) expect((await send(`x=${'a'.repeat(100_001)}${extra}`)).status).toBe(413)
    expect((await send(`x=${'a'.repeat(50_000)}`)).status).toBe(200)
    expect([state.spam.length, state.saved.length]).toEqual([0, 1])
  })
  it('asks for a reCAPTCHA when the owner turned it on', async () => {
    state.form!.recaptcha_on = true
    // Filling in the hidden field is no way around it.
    for (const body of ['x=1', 'x=1&_gotcha=bot']) expect((await send(body)).status).toBe(400)
    expect([state.saved, state.spam]).toEqual([[], []])
  })
  it('refuses JSON that is not an object', async () => {
    const json = { 'content-type': 'application/json' }
    for (const body of ['[1]', 'null', '"text"', '{broken']) expect((await send(body, json)).status).toBe(400)
    expect((await send('{"a":1}', json)).status).toBe(200)
  })
})

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
const sendFiles = (files: [string, Uint8Array<ArrayBuffer>, string][], fields: Record<string, string> = {}) => {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) body.set(k, v)
  for (const [field, bytes, name] of files) body.append(field, new File([bytes], name, { type: 'text/html' }))
  return POST(new NextRequest('https://formforge.test/f/form-1', { method: 'POST', body }), {
    params: Promise.resolve({ id: 'form-1' }),
  })
}

describe('POST /f/{id} with files', () => {
  it('stores the files and records them with the message', async () => {
    const res = await sendFiles([['cv', PDF, 'my cv é.pdf'], ['cv', PDF, 'two.pdf']], { name: 'Ada' })
    expect(res.status).toBe(200)
    const { p_data, p_submission_id, p_files } = state.saved[0]
    expect(p_data).toEqual({ name: 'Ada' })
    expect(p_files).toEqual([
      { storage_path: `form-1/${p_submission_id}/0`, size_bytes: 5, field: 'cv', filename: 'my cv é.pdf', mime: 'application/pdf' },
      { storage_path: `form-1/${p_submission_id}/1`, size_bytes: 5, field: 'cv', filename: 'two.pdf', mime: 'application/pdf' },
    ])
    expect([...state.bucket.values()]).toEqual(['application/pdf', 'application/pdf'])
  })
  it('ignores a file input that was left empty', async () => {
    expect((await sendFiles([['cv', new Uint8Array(), '']], { a: '1' })).status).toBe(200)
    expect(state.saved[0].p_files).toEqual([])
  })
  it('refuses bad files without saving anything', async () => {
    expect((await sendFiles([['cv', PDF, 'page.html']])).status).toBe(400)
    expect((await sendFiles([['cv', PDF, 'photo.png']])).status).toBe(400)
    expect((await sendFiles(Array.from({ length: 6 }, (_, i) => ['f', PDF, `${i}.pdf`]))).status).toBe(413)
    expect([state.saved.length, state.bucket.size]).toEqual([0, 0])
  })
  it('keeps files of likely spam, which can be moved back, but not of trapped bots', async () => {
    expect((await sendFiles([['cv', PDF, 'a.pdf']], { m: 'casino, payday loan' })).status).toBe(200)
    expect([state.saved[0].p_is_spam, state.bucket.size]).toEqual([true, 1])
    state.bucket.clear()
    expect((await sendFiles([['cv', PDF, 'a.pdf']], { _gotcha: 'bot' })).status).toBe(200)
    expect([state.spam.length, state.bucket.size]).toEqual([1, 0])
  })
  it('removes the files when the message is not saved', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const one: [string, Uint8Array<ArrayBuffer>, string][] = [['cv', PDF, 'a.pdf']]
    state.rpc = { data: false, error: null }
    expect([(await sendFiles(one)).status, state.bucket.size]).toEqual([402, 0])
    state.rpc = { data: null, error: { code: 'FF507', message: 'full' } }
    expect([(await sendFiles(one)).status, state.bucket.size]).toEqual([507, 0])
    state.rpc = { data: null, error: { code: 'FF403', message: 'account suspended' } }
    expect([(await sendFiles(one)).status, state.bucket.size]).toEqual([403, 0])
    state.rpc = { data: null, error: { code: '', message: 'connection lost' } }
    expect([(await sendFiles(one)).status, state.bucket.size]).toEqual([500, 1])
    state.bucket.clear()
    state.failUploadAt = 1
    expect((await sendFiles([...one, ...one])).status).toBe(500)
    expect(state.bucket.size).toBe(0)
    log.mockRestore()
  })
})
