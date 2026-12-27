import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ waited: 0 }))
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  connection: async () => { state.waited++ },
}))

import { GET } from './route'

// The real database client runs here. Only the network is replaced.
const network = (answer: (url: string, init: RequestInit) => Promise<Response>) =>
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => answer(String(url), init ?? {})))
const check = async () => {
  const res = await GET()
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() }
}
const DOWN = { status: 503, cache: 'no-store', body: { status: 'error', website: 'ok', database: 'error' } }

beforeEach(() => {
  state.waited = 0
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'secret-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

it('answers 200 when the database works, checked anew each time and never stored', async () => {
  network(async () => Response.json([{ id: 'private-form-id' }]))
  const ok = { status: 200, cache: 'no-store', body: { status: 'ok', website: 'ok', database: 'ok' } }
  expect(await check()).toEqual(ok)
  expect(await check()).toEqual(ok)
  expect(state.waited).toBe(2)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(String(vi.mocked(fetch).mock.calls[0][0])).toBe('https://db.example/rest/v1/forms?select=id&limit=1')
})
it('answers 503 without details when the database reports an error', async () => {
  network(async () => Response.json({ code: 'XX000', message: 'secret detail' }, { status: 500 }))
  expect(await check()).toEqual(DOWN)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('answers 503 when the database cannot be reached or refuses the key', async () => {
  network(async () => { throw new TypeError('connect ECONNREFUSED 10.0.0.1') })
  expect(await check()).toEqual(DOWN)
  network(async () => Response.json({ message: 'Invalid API key' }, { status: 401 }))
  expect(await check()).toEqual(DOWN)
})
it('answers 503 when a setting is missing', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
  network(async () => Response.json([]))
  expect(await check()).toEqual(DOWN)
  expect(fetch).not.toHaveBeenCalled()
})
it('gives up on a database that never answers, and keeps the key out of the log', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('too slow', 'TimeoutError')))
  network((_url, init) => new Promise((_resolve, reject) => {
    if (init.signal?.aborted) reject(init.signal.reason)
  }))
  expect(await check()).toEqual(DOWN)
  expect(timeout).toHaveBeenCalledWith(3000)
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret-key')
})
