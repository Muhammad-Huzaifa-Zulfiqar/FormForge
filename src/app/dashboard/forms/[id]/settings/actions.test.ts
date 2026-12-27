import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ user: null as null | object, name: null as null | string, deleted: [] as string[], renamed: [] as string[] }))
vi.mock('next/cache', () => ({ refresh: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: state.user } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.name === null ? null : { name: state.name }, error: null }) }) }) }),
}) }))
vi.mock('@/lib/forms', async (original) => ({
  ...(await original<object>()),
  renameForm: async (_s: unknown, _id: string, name: string) => { state.renamed.push(name); return state.name === null ? 'missing' : { name } },
  deleteForm: async (_s: unknown, id: string) => { state.deleted.push(id); return 'deleted' },
}))

import { remove, rename } from './actions'
const ID = '00000000-0000-4000-8000-000000000001'
const named = (name: string) => { const d = new FormData(); d.set('name', name); return d }
beforeEach(() => { Object.assign(state, { user: {}, name: 'My  form', deleted: [], renamed: [] }) })

it('deletes only after the right name was typed', async () => {
  for (const wrong of ['', 'my form', 'My', undefined]) expect((await remove(ID, wrong as string)).ok).toBe(false)
  expect(state.deleted).toEqual([])
  expect(await remove(ID, ' My form ')).toEqual({ ok: true, text: 'My  form was deleted.' })
  expect(state.deleted).toEqual([ID])
})
it('renames, and explains what is wrong', async () => {
  expect((await rename(ID, named(' New  name '))).ok).toBe(true)
  expect(state.renamed).toEqual(['New name'])
  expect((await rename(ID, named(' '))).text).toBe('Enter a name of up to 100 characters.')
  state.name = null
  expect((await rename(ID, named('a'))).text).toBe('This form no longer exists.')
  expect((await remove(ID, 'a')).text).toBe('This form no longer exists.')
  expect((await remove('x', 'a')).ok).toBe(false)
  expect(state.deleted).toEqual([])
})
it('needs a signed-in user', async () => {
  state.user = null
  await expect(rename(ID, named('a'))).rejects.toThrow('redirect /login')
  await expect(remove(ID, 'My form')).rejects.toThrow('redirect /login')
})
