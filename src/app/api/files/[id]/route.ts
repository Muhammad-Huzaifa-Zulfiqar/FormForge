import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { UPLOAD_BUCKET } from '@/lib/files'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Read as the user: row-level security only returns files of their own forms.
  const { id } = await params
  const { data: file } = await supabase
    .from('files')
    .select('storage_path, filename')
    .eq('id', id)
    .maybeSingle()
  if (!file) return NextResponse.json({ error: 'File not found' }, { status: 404 })

  // A one-minute link that always downloads, so an uploaded file never opens as a page.
  const { data: link, error } = await createAdminClient()
    .storage.from(UPLOAD_BUCKET)
    .createSignedUrl(file.storage_path, 60, { download: file.filename })
  if (error) {
    console.error('createSignedUrl failed:', error.message)
    return NextResponse.json({ error: 'Could not open the file' }, { status: 502 })
  }
  return NextResponse.redirect(link.signedUrl, {
    status: 302,
    headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  })
}
