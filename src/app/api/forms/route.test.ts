import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, added: [] as object[], error: null as null | object }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({
      insert: (row: object) => { state.added.push(row); return { select: () => ({ single: async () => ({ data: row, error: state.error }) }) } },
      select: () => ({ order: async () => ({ data: state.error ? null : [{ id: 'f1' }], error: state.error }) }),
    }),
  }),
}))

import { GET, POST } from './route'
const add = (body: object) => POST(new Request('https://x.test/', { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => { state.user = { id: 'u', email: 'Me@example.com' }; state.added = []; state.error = null })

it('sends alerts to the owner only', async () => {
  expect((await add({ name: 'A' })).status).toBe(201)
  expect((await add({ name: 'A', notify_email: 'me@example.com' })).status).toBe(201)
  expect((await add({ name: 'A', notify_email: null })).status).toBe(201)
  expect(state.added.map((r) => (r as { notify_email: unknown }).notify_email)).toEqual(['Me@example.com', 'Me@example.com', null])
  for (const other of ['stranger@example.com', '', ['me@example.com', 'x@example.com']]) {
    expect((await add({ name: 'A', notify_email: other })).status).toBe(400)
  }
  expect(state.added).toHaveLength(3)
})
it('needs a name and a signed-in user', async () => {
  expect((await add({})).status).toBe(400)
  state.user = null
  expect((await add({ name: 'A' })).status).toBe(401)
})
it('lists the forms of the signed-in user', async () => {
  const res = await GET()
  expect([res.status, await res.json()]).toEqual([200, [{ id: 'f1' }]])
  state.user = null
  expect((await GET()).status).toBe(401)
})
it('hides what the database said', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.error = { message: 'secret detail' }
  for (const res of [await GET(), await add({ name: 'A' })]) {
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret')
  }
  log.mockRestore()
})
