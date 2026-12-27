'use client'
import { useState, useTransition, type FormEvent } from 'react'
import type { Account } from '@/lib/admin'
import { updateUser, type Result } from '../actions'

export function UserControls({ user, isSelf }: { user: Pick<Account, 'id' | 'email' | 'role' | 'suspended' | 'quota'>; isSelf: boolean }) {
  const [busy, start] = useTransition()
  const [result, setResult] = useState<Result | null>(null)
  const name = user.email ?? 'this user'

  function save(change: Parameters<typeof updateUser>[1], question?: string) {
    if (question && !window.confirm(question)) return
    setResult(null)
    start(async () => {
      try {
        setResult(await updateUser(user.id, change))
      } catch {
        setResult({ ok: false, text: 'That did not work. Reload the page and try again.' })
      }
    })
  }
  function saveQuota(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    save({ quota: Number(new FormData(e.currentTarget).get('quota')) })
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <form onSubmit={saveQuota} className="flex items-center gap-2">
        <label className="flex items-center gap-2">
          Messages a month
          <input key={user.quota} name="quota" type="number" min={0} max={1000000} step={1} required defaultValue={user.quota}
            aria-label={`Messages a month for ${name}`} className="w-28 rounded border px-2 py-1" />
        </label>
        <button disabled={busy} className="underline disabled:opacity-50">Save</button>
      </form>
      {!isSelf && (
        <>
          <button type="button" disabled={busy} className="underline disabled:opacity-50"
            onClick={() => save({ suspended: !user.suspended }, user.suspended ? undefined
              : `Suspend ${name}? Their forms will stop accepting messages until you restore the account.`)}>
            {user.suspended ? 'Restore' : 'Suspend'}
          </button>
          <button type="button" disabled={busy} className="underline disabled:opacity-50"
            onClick={() => save({ role: user.role === 'admin' ? 'user' : 'admin' }, user.role === 'admin'
              ? `Remove ${name} as admin?`
              : `Make ${name} an admin? They will be able to see all users and change their accounts, including yours.`)}>
            {user.role === 'admin' ? 'Remove as admin' : 'Make admin'}
          </button>
        </>
      )}
      <span role="status" className={result?.ok === false ? 'text-red-600 dark:text-red-400' : 'text-gray-600 dark:text-gray-400'}>
        {busy ? 'Saving...' : result?.text}
      </span>
    </div>
  )
}
