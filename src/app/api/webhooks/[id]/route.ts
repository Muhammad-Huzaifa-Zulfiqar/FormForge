import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Row-level security only lets owners remove their own.
  const { id } = await params
  const { data } = await supabase.from('webhooks').delete().eq('id', id).select('id')
  if (!data?.length) return NextResponse.json({ error: 'Webhook not found' }, { status: 404 })
  return new NextResponse(null, { status: 204 })
}
