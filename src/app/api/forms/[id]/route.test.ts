import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: null as null | object, result: '' as unknown, calls: [] as unknown[] }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }) }))
vi.mock('@/lib/forms', async (original) => ({
  ...(await original<object>()),
  renameForm: async (_s: unknown, id: string, name: string) => { state.calls.push([id, name]); return state.result },
  deleteForm: async (_s: unknown, id: string) => { state.calls.push([id]); return state.result },
}))

import { DELETE, PATCH } from './route'
const ID = '00000000-0000-4000-8000-000000000001'
const send = (run: typeof PATCH | typeof DELETE, id: string, body?: unknown) =>
  run(new Request('https://x.test/', { method: 'POST', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id }) })
beforeEach(() => { Object.assign(state, { user: {}, result: '', calls: [] }) })

it('renames a form', async () => {
  state.result = { id: ID, name: 'New' }
  const res = await send(PATCH, ID, { name: ' New ', owner_id: 'someone' })
  expect([res.status, await res.json(), state.calls]).toEqual([200, { id: ID, name: 'New' }, [[ID, 'New']]])
  for (const body of [{}, { name: ' ' }, { name: 5 }, null]) expect((await send(PATCH, ID, body)).status).toBe(400)
})
it('deletes a form', async () => {
  state.result = 'deleted'
  expect((await send(DELETE, ID)).status).toBe(204)
})
it('refuses strangers, unknown forms and hides database errors', async () => {
  for (const run of [PATCH, DELETE]) {
    state.result = 'missing'
    expect((await send(run, ID, { name: 'a' })).status).toBe(404)
    state.calls = []
    expect((await send(run, 'not-an-id', { name: 'a' })).status).toBe(404)
    expect(state.calls).toEqual([])
    state.result = 'failed'
    expect((await send(run, ID, { name: 'a' })).status).toBe(500)
    state.user = null
    expect((await send(run, ID, { name: 'a' })).status).toBe(401)
    state.user = {}
  }
})
