import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ error: null as null | object, sent: [] as unknown[] }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({
  auth: { resetPasswordForEmail: async (...args: unknown[]) => { state.sent.push(args); return { error: state.error } } },
}) }))

import { sendLink } from './actions'
const typed = (email: string) => { const d = new FormData(); d.set('email', email); return d }

it('answers the same whether or not the email could be sent', async () => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://ff.example')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(sendLink(typed(' a@b.example '))).rejects.toThrow('redirect /forgot-password?sent=1')
  expect(state.sent).toEqual([['a@b.example', { redirectTo: 'https://ff.example/reset-password' }]])
  state.error = { code: 'user_not_found', status: 400 }
  await expect(sendLink(typed('no@b.example'))).rejects.toThrow('redirect /forgot-password?sent=1')
  expect(JSON.stringify(log.mock.calls)).not.toContain('no@b.example')
  await sendLink(typed(' '))
  expect(state.sent).toHaveLength(2)
  vi.unstubAllEnvs()
  log.mockRestore()
})
