import { Suspense } from 'react'
import Link from 'next/link'
import { connection } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ResetForm } from './reset-form'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

async function Content({ searchParams }: Props) {
  await connection()
  const { code, token_hash } = await searchParams
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  if (!code && !token_hash) {
    // Without a link, only someone who is signed in can choose a new password.
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (!user) return <p className="text-sm">This link has expired or was already used. Ask for a new one.</p>
  }
  return <ResetForm code={text(code)} tokenHash={text(token_hash)} />
}

export default function ResetPasswordPage(props: Props) {
  return (
    <main className="mx-auto mt-6 w-full max-w-sm p-4 sm:mt-24 sm:p-6">
      <h1 className="mb-4 text-2xl font-semibold">Choose a new password</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">Loading...</p>}>
        <Content {...props} />
      </Suspense>
      <Link href="/forgot-password" className="tap mt-4 text-sm underline">Send me a new link</Link>
    </main>
  )
}
