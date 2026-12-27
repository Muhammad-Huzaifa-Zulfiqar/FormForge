import { NextResponse } from 'next/server'
import { NAME_MAX, parseName } from '@/lib/forms'
import { createClient } from '@/lib/supabase/server'

// Database messages can describe the tables, so they only go to the server log.
function failed(what: string, message: string) {
  console.error(`Could not ${what}:`, message)
  return NextResponse.json({ error: `Could not ${what}` }, { status: 500 })
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // RLS guarantees users only ever see their own forms
  const { data, error } = await supabase
    .from('forms')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return failed('list forms', error.message)
  return NextResponse.json(data)
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const name = parseName(body?.name)
  const notify_email = body?.notify_email
  if (!name) {
    return NextResponse.json({ error: `name must have 1 to ${NAME_MAX} characters` }, { status: 400 })
  }

  // Alerts only go to the owner's own address. null turns them off.
  if (notify_email != null && String(notify_email).toLowerCase() !== user.email?.toLowerCase()) {
    return NextResponse.json({ error: 'notify_email must be the address of your account' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('forms')
    .insert({ owner_id: user.id, name, notify_email: notify_email === null ? null : user.email })
    .select()
    .single()
  if (error) return failed('create a form', error.message)
  return NextResponse.json(data, { status: 201 })
}
