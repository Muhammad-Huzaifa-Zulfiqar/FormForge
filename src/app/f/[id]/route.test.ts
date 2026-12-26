import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  form: null as null | { id: string; recaptcha_on: boolean; allowed_domain: string | null },
  recent: 0,
  rpc: { data: true as boolean | null, error: null as null | { code: string; message: string } },
  spam: [] as Record<string, unknown>[],
  saved: [] as Record<string, unknown>[],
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
})

describe('POST /f/{id}', () => {
  it('saves a message without the reserved fields', async () => {
    const res = await send('email=a%40b.example&_gotcha=&_redirect=x')
    expect(res.status).toBe(200)
    expect(state.saved[0]).toMatchObject({ p_form_id: 'form-1', p_data: { email: 'a@b.example' } })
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
    expect(state.spam[0]).toMatchObject({ is_spam: true, data: { x: '1' } })
    expect(state.saved).toHaveLength(0)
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
  it('refuses JSON that is not an object', async () => {
    const json = { 'content-type': 'application/json' }
    for (const body of ['[1]', 'null', '"text"', '{broken']) expect((await send(body, json)).status).toBe(400)
    expect((await send('{"a":1}', json)).status).toBe(200)
  })
})
