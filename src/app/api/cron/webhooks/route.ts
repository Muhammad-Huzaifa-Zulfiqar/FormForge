import { after, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { deliverDue } from '@/lib/webhooks'

// Called by the Supabase scheduler (sql/webhooks.sql) when a retry is waiting.
// Open on purpose: it only sends deliveries that are already due, once each.
export async function POST() {
  after(() => deliverDue(createAdminClient()))
  return NextResponse.json({ ok: true }, { status: 202 })
}
