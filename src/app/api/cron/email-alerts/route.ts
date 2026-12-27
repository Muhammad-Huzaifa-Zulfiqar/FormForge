import { after, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendDueAlerts } from '@/lib/email-alerts'

// Called by the Supabase scheduler (sql/email-alerts.sql) when a retry is waiting.
// Open on purpose: it only sends alerts that are already due, once each.
export async function POST() {
  after(() => sendDueAlerts(createAdminClient()))
  return NextResponse.json({ ok: true }, { status: 202 })
}
