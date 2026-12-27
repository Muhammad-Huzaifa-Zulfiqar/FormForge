import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ linkError: false, user: {} as null | object, updateError: null as null | { code: string }, log: [] as unknown[] }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async (c: string) => { state.log.push(['code', c]); return { error: state.linkError ? {} : null } },
      verifyOtp: async (o: object) => { state.log.push(['otp', o]); return { error: state.linkError ? {} : null } },
      getUser: async () => ({ data: { user: state.user } }),
      updateUser: async (u: object) => { state.log.push(['update', u]); return { error: state.updateError } },
      signOut: async (o: object) => { state.log.push(['signOut', o]) },
    },
  }),
}))

import { setPassword } from './actions'
const start = { error: '', linkUsed: false }
const send = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries({ password: 'new-pass', repeat: 'new-pass', ...fields })) f.set(k, v)
  return setPassword(start, f)
}
beforeEach(() => { Object.assign(state, { linkError: false, user: {}, updateError: null, log: [] }) })

it('uses the link, changes the password and signs out other devices', async () => {
  await expect(send({ code: 'c' })).rejects.toThrow('redirect /dashboard')
  expect(state.log).toEqual([['code', 'c'], ['update', { password: 'new-pass' }], ['signOut', { scope: 'others' }]])
  state.log = []
  await expect(send({ token_hash: 't' })).rejects.toThrow('redirect /dashboard')
  expect(state.log[0]).toEqual(['otp', { type: 'recovery', token_hash: 't' }])
})
it('checks the password before using up the link', async () => {
  expect((await send({ code: 'c', password: '1234567', repeat: '1234567' })).error).toContain('8 characters')
  expect((await send({ code: 'c', repeat: 'other-one' })).error).toContain('not the same')
  expect(state.log).toEqual([])
})
it('never changes a password with a bad link, even when someone is signed in', async () => {
  state.linkError = true
  expect((await send({ code: 'old' })).error).toContain('expired')
  state.user = null
  expect((await send({})).error).toContain('expired')
  expect(state.log).toEqual([['code', 'old']])
})
it('lets the user try another password after the link is used up', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  state.updateError = { code: 'same_password' }
  expect(await send({ code: 'c' })).toEqual({ linkUsed: true, error: 'Choose a password that is different from your old one.' })
  log.mockRestore()
})
