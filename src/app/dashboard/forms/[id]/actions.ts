'use server'
import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { UPLOAD_BUCKET } from '@/lib/files'
import { parseIds } from '@/lib/submissions'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { deliverDue } from '@/lib/webhooks'

// Moves or deletes messages. Returns a text for the user when it did not work.
export async function changeMessages(action: 'spam' | 'not_spam' | 'delete', ids: string[]): Promise<string | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Row-level security only finds messages of the user's own forms.
  const { data: own, error } = await supabase
    .from('submissions').select('id, files(storage_path)').in('id', parseIds(ids))
  if (error) return failed('find', error.message)
  const found = own.map((m) => m.id as string)
  const db = createAdminClient()

  if (found.length && action === 'delete') {
    const { data: deleted, error } = await supabase.from('submissions').delete().in('id', found).select('id')
    if (error) return failed('delete', error.message)
    // The database removed the file records. The files themselves are removed here.
    const gone = new Set(deleted.map((m) => m.id))
    const paths = own.filter((m) => gone.has(m.id)).flatMap((m) => m.files.map((f) => f.storage_path as string))
    if (paths.length) {
      const { error } = await db.storage.from(UPLOAD_BUCKET).remove(paths)
      if (error) console.error('Could not remove files of deleted messages:', error.message)
    }
  } else if (found.length && (action === 'spam' || action === 'not_spam')) {
    // Users cannot change messages themselves, so the server does it after the check above.
    const { error } = await db.from('submissions').update({ is_spam: action === 'spam' }).in('id', found)
    if (error) return failed('move', error.message)
    // The database queued the webhooks these messages missed (sql/spam-scoring.sql).
    if (action === 'not_spam') after(() => deliverDue(db))
  }
  refresh()
  return null
}

function failed(what: string, message: string): string {
  console.error(`Could not ${what} messages:`, message)
  return 'That did not work. Try again.'
}
