import { beforeEach, expect, it, vi } from 'vitest'

const id = '00000000-0000-4000-8000-000000000001'
const state = vi.hoisted(() => ({
  allowed: true, code: '', queued: true as unknown, calls: [] as [string, object][], sent: [] as string[], refreshed: 0,
}))
vi.mock('next/cache', () => ({ refresh: () => { state.refreshed++ } }))
vi.mock('next/server', () => ({ after: (work: () => void) => work() }))
vi.mock('@/lib/admin', () => ({
  requireAdmin: async () => {
    if (!state.allowed) throw new Error('not found')
    return { supabase: { rpc: async (name: string, args: object) => {
      state.calls.push([name, args])
      return state.code ? { data: null, error: { code: state.code, message: 'secret detail' } } : { data: state.queued, error: null }
    } } }
  },
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/webhooks', () => ({ deliverDue: () => { state.sent.push('webhook') } }))
vi.mock('@/lib/email-alerts', () => ({ sendDueAlerts: () => { state.sent.push('email') } }))

import { retryJob, updateUser } from './actions'
beforeEach(() => Object.assign(state, { allowed: true, code: '', queued: true, calls: [], sent: [], refreshed: 0 }))

it('sends only the change that was asked for', async () => {
  expect(await updateUser(id, { quota: 500 })).toEqual({ ok: true, text: 'Saved.' })
  expect(await updateUser(id, { suspended: false })).toEqual({ ok: true, text: 'Saved.' })
  expect(state.calls.map(([, args]) => args)).toEqual([
    { p_user_id: id, p_role: null, p_suspended: null, p_quota: 500 },
    { p_user_id: id, p_role: null, p_suspended: false, p_quota: null },
  ])
  expect(state.refreshed).toBe(2)
})
it('refuses everybody but admins before touching the database', async () => {
  state.allowed = false
  await expect(updateUser(id, { role: 'admin' })).rejects.toThrow('not found')
  await expect(retryJob('email', id)).rejects.toThrow('not found')
  expect([state.calls, state.sent]).toEqual([[], []])
})
it('refuses bad input', async () => {
  for (const quota of [-1, 1.5, NaN, 1_000_001, '5' as unknown as number]) expect((await updateUser(id, { quota })).ok).toBe(false)
  expect((await updateUser('x', { quota: 5 })).ok).toBe(false)
  expect((await retryJob('email', "' or 1=1")).ok).toBe(false)
  expect(state.calls).toEqual([])
})
it('explains refusals and hides database errors', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.code = 'FF400'
  expect((await updateUser(id, { role: 'user' })).text).toBe('That change is not allowed.')
  state.code = '42501'
  expect((await updateUser(id, { role: 'user' })).text).toBe('That did not work. Try again.')
  expect((await retryJob('webhook', id)).text).toBe('That did not work. Try again.')
  expect(state.refreshed).toBe(0)
  log.mockRestore()
})
it('sends a retried job at once, but not one that was already queued', async () => {
  await retryJob('webhook', id)
  await retryJob('email', id)
  state.queued = false
  expect((await retryJob('email', id)).text).toBe('Already queued or sent.')
  expect(state.sent).toEqual(['webhook', 'email'])
})
