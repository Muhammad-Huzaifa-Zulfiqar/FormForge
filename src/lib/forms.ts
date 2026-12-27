import { UPLOAD_BUCKET } from '@/lib/files'
import { createAdminClient } from '@/lib/supabase/admin'
import type { createClient } from '@/lib/supabase/server'

export const NAME_MAX = 100

export function parseName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.replace(/\s+/g, ' ').trim()
  return name && name.length <= NAME_MAX ? name : null
}

type UserClient = Awaited<ReturnType<typeof createClient>>
const failed = (what: string, message: string) => {
  console.error(`Could not ${what}:`, message)
  return 'failed' as const
}

// Both functions take the client of the signed-in user, so row-level security
// makes other people's forms look as if they did not exist.
export async function renameForm(
  supabase: UserClient, id: string, name: string
): Promise<Record<string, unknown> | 'missing' | 'failed'> {
  const { data, error } = await supabase
    .from('forms').update({ name }).eq('id', id).select('id, name, notify_email, allowed_domain, recaptcha_on, created_at')
  if (error) return failed('rename a form', error.message)
  return data[0] ?? 'missing'
}

export async function deleteForm(supabase: UserClient, id: string): Promise<'deleted' | 'missing' | 'failed'> {
  // Deleting the form also deletes its messages and file records, so note the files first.
  // Supabase returns at most 1000 rows at a time.
  const paths: string[] = []
  for (;;) {
    const { data, error } = await supabase
      .from('files').select('storage_path, submissions!inner(form_id)').eq('submissions.form_id', id)
      .order('id').range(paths.length, paths.length + 999)
    if (error) return failed('list the files of a form', error.message)
    if (!data.length) break
    paths.push(...data.map((f) => f.storage_path as string))
  }

  const { data, error } = await supabase.from('forms').delete().eq('id', id).select('id')
  if (error) return failed('delete a form', error.message)
  if (!data.length) return 'missing'

  const storage = createAdminClient().storage.from(UPLOAD_BUCKET)
  for (let i = 0; i < paths.length; i += 1000) {
    const { error } = await storage.remove(paths.slice(i, i + 1000))
    if (error) failed('remove files of a deleted form', error.message)
  }
  return 'deleted'
}
