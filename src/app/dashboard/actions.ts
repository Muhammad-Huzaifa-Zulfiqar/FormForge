'use server'
import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { NAME_MAX, parseName } from '@/lib/forms'
import { FAILED, type Result } from '@/lib/result'
import { createClient } from '@/lib/supabase/server'

export async function createForm(formData: FormData): Promise<Result> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const name = parseName(formData.get('name'))
  if (!name) return { ok: false, text: `Enter a name of up to ${NAME_MAX} characters.` }
  const { error } = await supabase.from('forms').insert({ owner_id: user.id, name, notify_email: user.email })
  if (error) {
    console.error('Could not create a form:', error.message)
    return FAILED
  }
  refresh()
  return { ok: true, text: `${name} was created.` }
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
