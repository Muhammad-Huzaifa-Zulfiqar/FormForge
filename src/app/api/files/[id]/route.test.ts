import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ user: null as null | object, file: null as null | object, signed: [] as unknown[] }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.file }) }) }) }),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (...args: unknown[]) => {
          state.signed.push([bucket, ...args])
          return { data: { signedUrl: 'https://storage.example/signed' }, error: null }
        },
      }),
    },
  }),
}))

import { GET } from './route'
const get = () => GET(new NextRequest('https://formforge.test/api/files/1'), { params: Promise.resolve({ id: '1' }) })

beforeEach(() => { state.user = null; state.file = null; state.signed = [] })

it('needs a signed-in owner before any link is made', async () => {
  expect((await get()).status).toBe(401)
  state.user = {}
  expect((await get()).status).toBe(404)
  expect(state.signed).toEqual([])
})
it('sends the owner to a short-lived download link', async () => {
  state.user = {}
  state.file = { storage_path: 'form/sub/0', filename: 'cv.pdf' }
  const res = await get()
  expect([res.status, res.headers.get('location')]).toEqual([302, 'https://storage.example/signed'])
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect(state.signed).toEqual([['form-uploads', 'form/sub/0', 60, { download: 'cv.pdf' }]])
})
