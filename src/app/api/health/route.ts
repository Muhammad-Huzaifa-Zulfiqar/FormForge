import { connection, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const TIMEOUT_MS = 3000

// The same client and table that every form message needs. No row is read back.
async function databaseWorks(): Promise<boolean> {
  try {
    const { error } = await createAdminClient()
      .from('forms')
      .select('id')
      .limit(1)
      .retry(false)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
    if (error) console.error('Health check: database problem:', error.code, error.message)
    return !error
  } catch (e) {
    // For example a missing setting. The reason only goes to the server log.
    console.error('Health check failed:', e instanceof Error ? e.message : 'unknown')
    return false
  }
}

// Public on purpose, for uptime monitors. It only says whether things work.
export async function GET() {
  await connection() // Never answered in advance at build time.
  const database = await databaseWorks()
  return NextResponse.json(
    { status: database ? 'ok' : 'error', website: 'ok', database: database ? 'ok' : 'error' },
    { status: database ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
