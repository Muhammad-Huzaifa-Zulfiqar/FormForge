'use client'
import { useActionState } from 'react'
import { PASSWORD_MIN } from '@/lib/password'
import { setPassword } from './actions'

export function ResetForm({ code, tokenHash }: { code: string; tokenHash: string }) {
  const [state, action, busy] = useActionState(setPassword, { error: '', linkUsed: false })
  const input = 'rounded border p-2'
  return (
    <form action={action} className="flex flex-col gap-3">
      {!state.linkUsed && code && <input type="hidden" name="code" value={code} />}
      {!state.linkUsed && tokenHash && <input type="hidden" name="token_hash" value={tokenHash} />}
      <label className="flex flex-col gap-1 text-sm">New password (min {PASSWORD_MIN} chars)
        <input className={input} type="password" name="password" required minLength={PASSWORD_MIN} autoComplete="new-password" />
      </label>
      <label className="flex flex-col gap-1 text-sm">Repeat it
        <input className={input} type="password" name="repeat" required minLength={PASSWORD_MIN} autoComplete="new-password" />
      </label>
      <button disabled={busy} className="rounded bg-black p-2 text-white disabled:opacity-50 dark:bg-white dark:text-black">
        {busy ? 'Saving...' : 'Save new password'}
      </button>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  )
}
