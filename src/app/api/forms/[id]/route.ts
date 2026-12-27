import { NextRequest, NextResponse } from 'next/server'
import { deleteForm, NAME_MAX, parseName, renameForm } from '@/lib/forms'
import { parseIds } from '@/lib/submissions'
import { createClient } from '@/lib/supabase/server'

type Context = { params: Promise<{ id: string }> }
const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

async function open(params: Context['params']) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { supabase, user, id: parseIds([(await params).id])[0] }
}

export async function PATCH(req: NextRequest, { params }: Context) {
  const { supabase, user, id } = await open(params)
  if (!user) return fail('Unauthorized', 401)
  const name = parseName((await req.json().catch(() => null))?.name)
  if (!name) return fail(`name must have 1 to ${NAME_MAX} characters`, 400)
  const form = id ? await renameForm(supabase, id, name) : 'missing'
  if (form === 'missing') return fail('Form not found', 404)
  if (form === 'failed') return fail('Could not save the form', 500)
  return NextResponse.json(form)
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  const { supabase, user, id } = await open(params)
  if (!user) return fail('Unauthorized', 401)
  const result = id ? await deleteForm(supabase, id) : 'missing'
  if (result === 'missing') return fail('Form not found', 404)
  if (result === 'failed') return fail('Could not delete the form', 500)
  return new NextResponse(null, { status: 204 })
}
