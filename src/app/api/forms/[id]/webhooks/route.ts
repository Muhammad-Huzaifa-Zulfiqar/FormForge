import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { parseTarget } from '@/lib/webhooks'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const target = parseTarget(body?.target_url)
  if (!target) return NextResponse.json({ error: 'target_url must be a public https address' }, { status: 400 })

  // Row-level security hides other people's forms, so theirs answer 404 too.
  const { id } = await params
  const { data: form } = await supabase.from('forms').select('id').eq('id', id).maybeSingle()
  if (!form) return NextResponse.json({ error: 'Form not found' }, { status: 404 })

  const { data: same } = await supabase
    .from('webhooks').select('id').eq('form_id', id).eq('target_url', target).limit(1)
  if (same?.length) return NextResponse.json({ error: 'This form already sends to that address' }, { status: 409 })

  const { data, error } = await supabase
    .from('webhooks')
    .insert({ form_id: id, target_url: target })
    .select('id, form_id, target_url, active, secret')
    .single()
  if (error?.code === 'FF409') {
    return NextResponse.json({ error: 'A form can have up to 3 webhooks' }, { status: 409 })
  }
  if (error) {
    console.error('Adding a webhook failed:', error.code, error.message)
    return NextResponse.json({ error: 'Could not add the webhook' }, { status: 500 })
  }
  return NextResponse.json(data, { status: 201 })
}
