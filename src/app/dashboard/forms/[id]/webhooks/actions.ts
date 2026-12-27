'use server'
import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { FAILED, type Result } from '@/lib/result'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { deliverDue, parseTarget } from '@/lib/webhooks'

async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  return { supabase, user }
}

const problem = (text: string): Result => ({ ok: false, text })
function done(text: string): Result {
  refresh()
  return { ok: true, text }
}

// In every action below, row-level security limits the user to their own rows.
export async function setEmailAlerts(formId: string, on: boolean): Promise<Result> {
  const { supabase, user } = await signedIn()
  const { error } = await supabase.from('forms').update({ notify_email: on ? user.email : null }).eq('id', formId)
  return error ? problem('The email setting could not be saved. Try again.') : done(`Email alerts are ${on ? 'on' : 'off'}.`)
}

export async function addWebhook(formId: string, formData: FormData): Promise<Result> {
  const { supabase } = await signedIn()
  const target = parseTarget(formData.get('target_url'))
  if (!target) return problem('Enter a public address that starts with https://')
  const { data: same } = await supabase
    .from('webhooks').select('id').eq('form_id', formId).eq('target_url', target).limit(1)
  if (same?.length) return problem('This form already sends to that address.')
  const { error } = await supabase.from('webhooks').insert({ form_id: formId, target_url: target })
  if (error?.code === 'FF409') return problem('A form can have up to 3 webhooks. Remove one first.')
  return error ? problem('The webhook could not be saved. Try again.') : done('Webhook added.')
}

export async function removeWebhook(id: string): Promise<Result> {
  const { supabase } = await signedIn()
  const { error } = await supabase.from('webhooks').delete().eq('id', id)
  return error ? FAILED : done('Webhook removed.')
}

export async function sendAgain(id: string): Promise<Result> {
  const { supabase } = await signedIn()
  const { data: own } = await supabase.from('webhook_deliveries').select('id').eq('id', id).maybeSingle()
  if (!own) return FAILED
  // Users cannot change deliveries themselves, so the server does it after that check.
  const db = createAdminClient()
  const { error } = await db
    .from('webhook_deliveries')
    .update({ status: 'pending', attempts: 0, run_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'failed')
  if (error) return FAILED
  after(() => deliverDue(db))
  return done('Sending again. Refresh the page in a moment to see the result.')
}
