'use server'
import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { deleteForm, NAME_MAX, parseName, renameForm } from '@/lib/forms'
import { FAILED, type Result } from '@/lib/result'
import { parseIds } from '@/lib/submissions'
import { createClient } from '@/lib/supabase/server'

const GONE: Result = { ok: false, text: 'This form no longer exists.' }

async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  return supabase
}

export async function rename(formId: string, data: FormData): Promise<Result> {
  const supabase = await signedIn()
  const [id] = parseIds([formId])
  if (!id) return GONE
  const name = parseName(data.get('name'))
  if (!name) return { ok: false, text: `Enter a name of up to ${NAME_MAX} characters.` }
  const form = await renameForm(supabase, id, name)
  if (form === 'failed') return FAILED
  if (form === 'missing') return GONE
  refresh()
  return { ok: true, text: 'Name saved.' }
}

// The page asks for the name as well. Checking it here again protects a form that
// was renamed in another tab, or a request that did not come from the page.
export async function remove(formId: string, typedName: string): Promise<Result> {
  const supabase = await signedIn()
  const [id] = parseIds([formId])
  if (!id) return GONE
  const { data: form, error } = await supabase.from('forms').select('name').eq('id', id).maybeSingle()
  if (error) {
    console.error('Could not read a form:', error.message)
    return FAILED
  }
  if (!form) return GONE
  if (!sameName(typedName, form.name)) return { ok: false, text: 'The name does not match. Nothing was deleted.' }
  const result = await deleteForm(supabase, id)
  if (result === 'failed') return FAILED
  if (result === 'missing') return GONE
  return { ok: true, text: `${form.name} was deleted.` }
}

function sameName(typed: unknown, name: string): boolean {
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
  return typeof typed === 'string' && plain(typed) === plain(name)
}
