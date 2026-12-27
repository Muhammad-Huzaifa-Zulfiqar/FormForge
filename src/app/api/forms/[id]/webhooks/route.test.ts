import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  user: null as null | object,
  form: null as null | object,
  insert: { data: { id: 'w' } as null | object, error: null as null | { code: string; message: string } },
  removed: [] as object[],
  same: [] as object[],
  added: [] as object[],
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) =>
      table === 'forms'
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.form }) }) }) }
        : {
            select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: state.same }) }) }) }),
            insert: (row: object) => { state.added.push(row); return { select: () => ({ single: async () => state.insert }) } },
            delete: () => ({ eq: () => ({ select: async () => ({ data: state.removed }) }) }),
          },
  }),
}))

import { POST } from './route'
import { DELETE } from '../../../webhooks/[id]/route'
const params = { params: Promise.resolve({ id: 'f' }) }
const add = (body: string) => POST(new NextRequest('https://x.test/', { method: 'POST', body }), params)
const good = JSON.stringify({ target_url: 'https://example.com/hook' })

beforeEach(() => {
  Object.assign(state, { user: {}, form: {}, removed: [], same: [], added: [], insert: { data: { id: 'w' }, error: null } })
})

it('adds a webhook to a form the user owns', async () => {
  expect((await add(good)).status).toBe(201)
  expect(state.added).toEqual([{ form_id: 'f', target_url: 'https://example.com/hook' }])
})
it('refuses strangers, bad addresses, other forms and a fourth webhook', async () => {
  state.insert = { data: null, error: { code: 'FF409', message: '' } }
  expect((await add(good)).status).toBe(409)
  state.added = []
  for (const bad of ['', 'null', '{}', '{"target_url":"http://example.com"}', '{"target_url":"https://127.0.0.1"}']) {
    expect((await add(bad)).status).toBe(400)
  }
  state.form = null
  expect((await add(good)).status).toBe(404)
  state.user = null
  expect((await add(good)).status).toBe(401)
  expect(state.added).toEqual([])
})
it('refuses an address the form already has', async () => {
  state.same = [{ id: 'w' }]
  expect((await add(good)).status).toBe(409)
  expect(state.added).toEqual([])
})
it('removes only what the user owns', async () => {
  const remove = () => DELETE(new NextRequest('https://x.test/', { method: 'DELETE' }), params)
  expect((await remove()).status).toBe(404)
  state.removed = [{ id: 'f' }]
  expect((await remove()).status).toBe(204)
  state.user = null
  expect((await remove()).status).toBe(401)
})
