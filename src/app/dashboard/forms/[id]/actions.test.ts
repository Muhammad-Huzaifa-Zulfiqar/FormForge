import { beforeEach, expect, it, vi } from 'vitest'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const state = vi.hoisted(() => ({
  user: null as null | object, own: [] as { id: string; files: { storage_path: string }[] }[],
  deleted: [] as string[], removed: [] as string[], updated: [] as unknown[], after: 0, fail: '',
}))
const result = (step: string, data: unknown) => Promise.resolve(state.fail === step ? { data: null, error: { message: 'secret detail' } } : { data, error: null })
vi.mock('next/cache', () => ({ refresh: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('next/server', () => ({ after: () => { state.after++ } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({
      select: () => ({ in: (_c: string, ids: string[]) => result('find', state.own.filter((m) => ids.includes(m.id))) }),
      delete: () => ({ in: (_c: string, ids: string[]) => ({ select: () => { state.deleted = ids; return result('delete', ids.map((id) => ({ id }))) } }) }),
    }),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ update: (change: object) => ({ in: (_c: string, ids: string[]) => { state.updated.push([change, ids]); return result('move', null) } }) }),
    storage: { from: () => ({ remove: async (paths: string[]) => { state.removed = paths; return { error: null } } }) },
  }),
}))

import { changeMessages } from './actions'
beforeEach(() => {
  Object.assign(state, { user: {}, deleted: [], removed: [], updated: [], after: 0, fail: '' })
  state.own = [{ id: id(1), files: [{ storage_path: 'f/1/0' }, { storage_path: 'f/1/1' }] }, { id: id(2), files: [] }]
})

it('moves only messages of the signed-in user', async () => {
  expect(await changeMessages('spam', [id(1), id(9)])).toBe(null)
  expect(await changeMessages('not_spam', [id(1), id(2)])).toBe(null)
  expect(state.updated).toEqual([[{ is_spam: true }, [id(1)]], [{ is_spam: false }, [id(1), id(2)]]])
  expect(state.after).toBe(1) // missed webhooks go out after a rescue
  expect(await changeMessages('spam', [id(9)])).toBe(null)
  expect(state.updated).toHaveLength(2)
  state.user = null
  await expect(changeMessages('delete', [id(1)])).rejects.toThrow('redirect /login')
})
it('deletes messages together with their files', async () => {
  expect(await changeMessages('delete', [id(1), id(2), id(9)])).toBe(null)
  expect([state.deleted, state.removed]).toEqual([[id(1), id(2)], ['f/1/0', 'f/1/1']])
})
it('does nothing for an unknown action and hides database errors', async () => {
  await changeMessages('x' as 'spam', [id(1)])
  expect([state.updated, state.deleted]).toEqual([[], []])
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const [step, action] of [['find', 'spam'], ['move', 'spam'], ['delete', 'delete']] as const) {
    state.fail = step
    expect(await changeMessages(action, [id(1)])).toBe('That did not work. Try again.')
  }
  expect(state.removed).toEqual([]) // a failed delete keeps the files
  log.mockRestore()
})
