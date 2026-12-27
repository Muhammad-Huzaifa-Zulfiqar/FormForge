import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Overview = {
  days: { day: string; messages: number; spam: number; delivered: number; failed: number }[]
  users: number; new_users: number; suspended: number; forms: number
  file_bytes: number; waiting_jobs: number; failed_jobs: number
}
export type Account = {
  id: string; email: string | null; created_at: string; last_sign_in_at: string | null
  role: 'user' | 'admin'; suspended: boolean; quota: number; forms: number; used: number
}
export type FailedJob = {
  kind: 'webhook' | 'email'; id: string; form_name: string; owner_email: string | null
  sent_to: string; attempts: number; last_error: string | null; created_at: string
}
export type AuditEntry = {
  id: number; actor_email: string | null; action: string; target: string | null
  detail: Record<string, unknown>; created_at: string
}

// For the top of every admin page and action. Others get "not found", so the portal
// does not give itself away. This only hides the pages: the database functions in
// sql/admin-portal.sql check the role again, with the visitor's own session.
export async function requireAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: admin } = await supabase.rpc('is_admin')
  if (admin !== true) notFound()
  return { supabase, user }
}

export const dateTime = (value: string) => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })

const NAMES: Record<string, string> = { role: 'Role', suspended: 'Suspended', quota: 'Monthly messages', kind: 'Type' }
const word = (v: unknown) => (v === true ? 'yes' : v === false ? 'no' : String(v))

// {"quota":[50,500]} becomes "Monthly messages: 50 to 500".
export function describeDetail(detail: Record<string, unknown>): string {
  return Object.entries(detail)
    .map(([key, v]) => `${NAMES[key] ?? key}: ${Array.isArray(v) ? v.map(word).join(' to ') : word(v)}`)
    .join('. ')
}
