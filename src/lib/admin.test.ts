import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: null as null | object, admin: null as unknown, asked: [] as string[] }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`) },
  notFound: () => { throw new Error('not found') },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    rpc: async (name: string) => { state.asked.push(name); return { data: state.admin } },
  }),
}))

import { describeDetail, requireAdmin } from './admin'
beforeEach(() => Object.assign(state, { user: { id: 'me' }, admin: true, asked: [] }))

it('lets only admins in', async () => {
  expect((await requireAdmin()).user).toEqual({ id: 'me' })
  // Also closed when the database gives no clear answer.
  for (const answer of [false, null, undefined, 'true', 1]) {
    state.admin = answer
    await expect(requireAdmin()).rejects.toThrow('not found')
  }
  state.user = null
  state.asked = []
  await expect(requireAdmin()).rejects.toThrow('redirect /login')
  expect(state.asked).toEqual([])
})
it('describes a change in words', () => {
  expect(describeDetail({ quota: [50, 500], suspended: [false, true] })).toBe('Monthly messages: 50 to 500. Suspended: no to yes')
  expect(describeDetail({ kind: 'email' })).toBe('Type: email')
  expect(describeDetail({ new_field: 1 })).toBe('new_field: 1')
})
