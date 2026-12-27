import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: null as null | object, error: null as null | object, rows: [] as unknown[], signedOut: 0 }))
vi.mock('next/cache', () => ({ refresh: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: state.user } }), signOut: async () => { state.signedOut++ } },
  from: () => ({ insert: async (row: unknown) => { state.rows.push(row); return { error: state.error } } }),
}) }))

import { createForm, signOut } from './actions'
const named = (name: string) => { const d = new FormData(); d.set('name', name); d.set('owner_id', 'someone-else'); return d }
beforeEach(() => { Object.assign(state, { user: { id: 'u1', email: 'a@b.example' }, error: null, rows: [], signedOut: 0 }) })
afterEach(() => { vi.restoreAllMocks() })

it('creates a form that belongs to the signed-in user', async () => {
  expect(await createForm(named(' Contact  us '))).toEqual({ ok: true, text: 'Contact us was created.' })
  expect(state.rows).toEqual([{ owner_id: 'u1', name: 'Contact us', notify_email: 'a@b.example' }])
})
it('refuses bad names and hides database errors', async () => {
  expect((await createForm(named(' '))).ok).toBe(false)
  expect((await createForm(named('x'.repeat(101)))).ok).toBe(false)
  expect(state.rows).toEqual([])
  vi.spyOn(console, 'error').mockImplementation(() => {})
  state.error = { message: 'secret detail' }
  const result = await createForm(named('a'))
  expect(result.ok).toBe(false)
  expect(result.text).not.toContain('secret')
})
it('needs a signed-in user, and signs out', async () => {
  await expect(signOut()).rejects.toThrow('redirect /login')
  expect(state.signedOut).toBe(1)
  state.user = null
  await expect(createForm(named('a'))).rejects.toThrow('redirect /login')
  expect(state.rows).toEqual([])
})
