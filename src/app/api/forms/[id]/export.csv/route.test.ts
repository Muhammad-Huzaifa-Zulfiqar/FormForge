import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ user: null as null | object, form: null as null | { name: string }, rows: 0, log: [] as unknown[][], error: null as null | object }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      if (table === 'forms') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.form }) }) }) }
      const query: object = new Proxy({}, {
        get: (_t, name) => (...args: number[]) => {
          state.log.push([name, ...args])
          if (name !== 'range') return query
          const n = Math.max(0, Math.min(state.rows, args[1] + 1) - args[0])
          return Promise.resolve({
            error: state.error,
            data: Array.from({ length: n }, (_, i) => ({ data: { n: args[0] + i }, is_spam: false, spam_score: 0, created_at: '2026-12-27T00:00:00Z', files: [] })),
          })
        },
      })
      return query
    },
  }),
}))

import { GET } from './route'
const get = (query = '') => GET(new NextRequest(`https://x.test/${query}`), { params: Promise.resolve({ id: 'f' }) })
const id = '00000000-0000-4000-8000-000000000001'
beforeEach(() => { Object.assign(state, { user: {}, form: { name: 'Contact / "Zoë"\r\n' }, rows: 2, log: [], error: null }) })

it('needs a signed-in owner', async () => {
  state.form = null
  expect((await get()).status).toBe(404)
  state.user = null
  expect((await get()).status).toBe(401)
})
it('downloads the filtered messages, newest first', async () => {
  state.rows = 2500
  const res = await get('?view=spam&q=ada')
  expect(res.headers.get('content-disposition')).toBe('attachment; filename="contact-zo-messages.csv"')
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  const lines = (await res.text()).trim().split('\r\n')
  expect(lines).toHaveLength(2501)
  expect([lines[1], lines[2500]].map((l) => l.split(',')[3])).toEqual(['2499', '0'])
  expect(state.log).toContainEqual(['eq', 'is_spam', true])
  expect(state.log).toContainEqual(['ilike', 'search_text', '%ada%'])
})
it('downloads chosen messages only', async () => {
  expect((await get(`?ids=${id},bad`)).status).toBe(200)
  expect(state.log).toContainEqual(['in', 'id', [id]])
  expect((await get('?ids=')).status).toBe(400)
  expect((await get('?ids=bad')).status).toBe(400)
})
it('refuses too many messages and hides database errors', async () => {
  state.rows = 10_001
  expect((await get()).status).toBe(413)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.error = { code: 'X', message: 'secret detail' }
  const res = await get()
  expect([res.status, await res.json()]).toEqual([500, { error: 'Could not export the messages' }])
  log.mockRestore()
})
