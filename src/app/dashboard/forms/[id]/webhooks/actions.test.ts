import { beforeEach, expect, it, vi } from 'vitest'

type Call = { client: string; table: string; steps: unknown[][] }
const state = vi.hoisted(() => ({
  user: null as null | object, calls: [] as Call[], after: [] as (() => unknown)[],
  answer: (() => ({ data: [], error: null })) as (call: Call) => unknown,
}))
// Records every step of a query, and answers when the query is awaited.
const client = vi.hoisted(() => (name: string) => ({
  auth: { getUser: async () => ({ data: { user: state.user } }) },
  from: (table: string) => {
    const call: Call = { client: name, table, steps: [] }
    state.calls.push(call)
    const query: object = new Proxy({}, {
      get: (_t, step: string) => step === 'then'
        ? (resolve: (v: unknown) => void) => resolve(state.answer(call))
        : (...args: unknown[]) => { call.steps.push([step, ...args]); return query },
    })
    return query
  },
}))
vi.mock('next/cache', () => ({ refresh: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => { state.after.push(task) } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client('user') }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client('server') }))

import { addWebhook, removeWebhook, sendAgain, setEmailAlerts } from './actions'
const address = (url: string) => { const d = new FormData(); d.set('target_url', url); return d }
const did = (step: string) => state.calls.flatMap((c) => c.steps.filter((s) => s[0] === step).map((s) => s[1]))
beforeEach(() => {
  Object.assign(state, { user: { email: 'a@b.example' }, calls: [], after: [], answer: () => ({ data: [], error: null }) })
})

it('adds a public address once', async () => {
  expect((await addWebhook('f1', address('https://hooks.example/x'))).ok).toBe(true)
  expect(did('insert')).toEqual([{ form_id: 'f1', target_url: 'https://hooks.example/x' }])
  state.calls = []
  state.answer = () => ({ data: [{ id: 'w1' }], error: null })
  expect((await addWebhook('f1', address('https://hooks.example/x'))).text).toBe('This form already sends to that address.')
  expect(did('insert')).toEqual([])
})
it('refuses private addresses without asking the database', async () => {
  for (const url of ['', 'http://a.example/', 'https://127.0.0.1/', 'https://169.254.169.254/latest', 'javascript:alert(1)']) {
    expect((await addWebhook('f1', address(url))).ok).toBe(false)
  }
  expect(state.calls).toEqual([])
})
it('explains the limit of 3 and hides other database errors', async () => {
  const failing = (code: string) => (c: Call) => ({ data: [], error: c.steps[0][0] === 'insert' ? { code, message: 'secret detail' } : null })
  state.answer = failing('FF409')
  expect((await addWebhook('f1', address('https://a.example/'))).text).toContain('up to 3 webhooks')
  state.answer = failing('X')
  expect((await addWebhook('f1', address('https://a.example/'))).text).toBe('The webhook could not be saved. Try again.')
})
it('sends email alerts to the own address only, and turns them off', async () => {
  expect((await setEmailAlerts('f1', true)).text).toBe('Email alerts are on.')
  expect((await setEmailAlerts('f1', false)).text).toBe('Email alerts are off.')
  expect(did('update')).toEqual([{ notify_email: 'a@b.example' }, { notify_email: null }])
  state.answer = () => ({ error: { message: 'secret detail' } })
  expect((await setEmailAlerts('f1', true)).text).not.toContain('secret')
})
it('removes a webhook as the user, so other people keep theirs', async () => {
  expect((await removeWebhook('w1')).ok).toBe(true)
  expect(state.calls.map((c) => [c.client, c.table, c.steps])).toEqual([['user', 'webhooks', [['delete'], ['eq', 'id', 'w1']]]])
  state.answer = () => ({ error: {} })
  expect((await removeWebhook('w1')).ok).toBe(false)
})
it('sends a failed delivery again only after checking who owns it', async () => {
  state.answer = () => ({ data: null, error: null })
  expect((await sendAgain('d1')).ok).toBe(false)
  expect(state.calls.map((c) => c.client)).toEqual(['user'])
  state.answer = () => ({ data: { id: 'd1' }, error: null })
  expect((await sendAgain('d1')).ok).toBe(true)
  expect(state.calls.at(-1)).toMatchObject({ client: 'server', table: 'webhook_deliveries' })
  expect(state.calls.at(-1)!.steps).toContainEqual(['eq', 'status', 'failed'])
  expect(state.after).toHaveLength(1)
  state.answer = (c) => ({ data: { id: 'd1' }, error: c.client === 'server' ? {} : null })
  expect((await sendAgain('d1')).ok).toBe(false)
  expect(state.after).toHaveLength(1)
})
it('needs a signed-in user', async () => {
  state.user = null
  for (const run of [() => addWebhook('f1', address('https://a.example/')), () => removeWebhook('w1'), () => sendAgain('d1'), () => setEmailAlerts('f1', true)]) {
    await expect(run()).rejects.toThrow('redirect /login')
  }
  expect(state.calls).toEqual([])
})
