import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ after: [] as (() => unknown)[], ran: [] as string[] }))
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: () => unknown) => { state.after.push(task) },
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/webhooks', () => ({ deliverDue: async () => { state.ran.push('webhooks'); return 7 } }))
vi.mock('@/lib/email-alerts', () => ({ sendDueAlerts: async () => { state.ran.push('emails'); return 7 } }))

import { POST as emails } from './email-alerts/route'
import { POST as webhooks } from './webhooks/route'

it('answers at once, does the work afterwards and says nothing about it', async () => {
  for (const run of [webhooks, emails]) {
    const res = await run()
    expect([res.status, await res.json()]).toEqual([202, { ok: true }])
  }
  expect(state.ran).toEqual([])
  for (const task of state.after) await task()
  expect(state.ran).toEqual(['webhooks', 'emails'])
})
