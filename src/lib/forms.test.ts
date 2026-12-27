import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ files: 0, own: true, fail: '', steps: [] as string[], removed: [] as string[][] }))
const answer = (step: string, data: unknown[]) => {
  state.steps.push(step)
  return Promise.resolve(state.fail === step ? { data: null, error: { message: 'secret detail' } } : { data, error: null })
}
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ storage: { from: () => ({
    remove: async (paths: string[]) => { state.steps.push('storage'); state.removed.push(paths); return { error: state.fail === 'storage' ? { message: 'x' } : null } },
  }) } }),
}))
const supabase = {
  from: (table: string) => table === 'files'
    ? { select: () => ({ eq: () => ({ order: () => ({ range: (from: number, to: number) =>
        answer('files', Array.from({ length: Math.max(0, Math.min(to + 1, state.files) - from) }, (_, i) => ({ storage_path: `p${from + i}` }))) }) }) }) }
    : { delete: () => ({ eq: () => ({ select: () => answer('form', state.own ? [{ id: 'f' }] : []) }) }),
        update: (change: object) => ({ eq: () => ({ select: () => answer('rename', state.own ? [{ id: 'f', ...change }] : []) }) }) },
} as never

import { deleteForm, NAME_MAX, parseName, renameForm } from './forms'
beforeEach(() => { Object.assign(state, { files: 0, own: true, fail: '', steps: [], removed: [] }) })

it('tidies names and refuses empty or long ones', () => {
  expect(parseName('  My \n form ')).toBe('My form')
  expect(parseName('x'.repeat(NAME_MAX))).toHaveLength(NAME_MAX)
  for (const bad of ['', '   ', 'x'.repeat(NAME_MAX + 1), null, 5, ['a']]) expect(parseName(bad)).toBe(null)
})
it('removes every stored file, but only after the form is gone', async () => {
  state.files = 2300
  expect(await deleteForm(supabase, 'f')).toBe('deleted')
  expect(state.removed.map((r) => r.length)).toEqual([1000, 1000, 300])
  expect(new Set(state.removed.flat()).size).toBe(2300)
  expect(state.steps.indexOf('storage')).toBeGreaterThan(state.steps.indexOf('form'))
})
it("keeps the files when the form is someone else's or cannot be deleted", async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.files = 2
  state.own = false
  expect(await deleteForm(supabase, 'f')).toBe('missing')
  expect(await renameForm(supabase, 'f', 'a')).toBe('missing')
  for (const step of ['files', 'form']) {
    Object.assign(state, { own: true, fail: step })
    expect(await deleteForm(supabase, 'f')).toBe('failed')
  }
  state.fail = 'rename'
  expect(await renameForm(supabase, 'f', 'a')).toBe('failed')
  expect(state.removed).toEqual([])
  state.fail = 'storage' // the form is gone, so this only goes to the log
  expect(await deleteForm(supabase, 'f')).toBe('deleted')
  log.mockRestore()
})
