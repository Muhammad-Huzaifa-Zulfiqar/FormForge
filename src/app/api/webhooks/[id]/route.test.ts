import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: {} as null | object, removed: [] as object[] }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: state.user } }) },
  from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: state.removed }) }) }) }),
}) }))

import { DELETE } from './route'
const status = async () => (await DELETE({} as never, { params: Promise.resolve({ id: 'w1' }) })).status

it('removes a webhook of the signed-in user only', async () => {
  state.removed = [{ id: 'w1' }]
  expect(await status()).toBe(204)
  state.removed = []
  expect(await status()).toBe(404)
  state.user = null
  expect(await status()).toBe(401)
})
