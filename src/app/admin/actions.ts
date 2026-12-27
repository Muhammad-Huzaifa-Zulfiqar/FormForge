'use server'
import { refresh } from 'next/cache'
import { after } from 'next/server'
import { requireAdmin } from '@/lib/admin'
import { sendDueAlerts } from '@/lib/email-alerts'
import { parseIds } from '@/lib/submissions'
import { createAdminClient } from '@/lib/supabase/admin'
import { deliverDue } from '@/lib/webhooks'

export type Result = { ok: boolean; text: string }
const FAILED: Result = { ok: false, text: 'That did not work. Try again.' }
const TEXT: Record<string, string> = {
  FF400: 'That change is not allowed.',
  FF404: 'That user no longer exists.',
}

// Both actions run with the admin's own session. The database checks the role again
// and writes the audit log in the same step as the change.
export async function updateUser(id: string, change: { role?: 'user' | 'admin'; suspended?: boolean; quota?: number }): Promise<Result> {
  const { supabase } = await requireAdmin()
  const [userId] = parseIds([id])
  if (!userId) return FAILED
  const { role, suspended, quota } = change ?? {}
  if (quota !== undefined && !(Number.isInteger(quota) && quota >= 0 && quota <= 1_000_000)) {
    return { ok: false, text: 'Enter a whole number from 0 to 1,000,000.' }
  }
  const { error } = await supabase.rpc('admin_update_user', {
    p_user_id: userId, p_role: role ?? null, p_suspended: suspended ?? null, p_quota: quota ?? null,
  })
  if (error) {
    if (TEXT[error.code]) return { ok: false, text: TEXT[error.code] }
    console.error('admin_update_user failed:', error.code, error.message)
    return FAILED
  }
  refresh()
  return { ok: true, text: 'Saved.' }
}

export async function retryJob(kind: 'webhook' | 'email', id: string): Promise<Result> {
  const { supabase } = await requireAdmin()
  const [jobId] = parseIds([id])
  if (!jobId) return FAILED
  const { data: queued, error } = await supabase.rpc('admin_retry_job', { p_kind: kind, p_id: jobId })
  if (error) {
    console.error('admin_retry_job failed:', error.code, error.message)
    return FAILED
  }
  if (queued) {
    const db = createAdminClient()
    after(() => (kind === 'email' ? sendDueAlerts(db) : deliverDue(db)))
  }
  refresh()
  return { ok: true, text: queued ? 'Queued.' : 'Already queued or sent.' }
}
