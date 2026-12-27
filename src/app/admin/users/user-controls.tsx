'use client'
import type { FormEvent } from 'react'
import { useAction } from '@/components/use-action'
import type { Account } from '@/lib/admin'
import { updateUser } from '../actions'

export function UserControls({ user, isSelf }: { user: Pick<Account, 'id' | 'email' | 'role' | 'suspended' | 'quota'>; isSelf: boolean }) {
  const [busy, run] = useAction()
  const name = user.email ?? 'this user'

  function save(change: Parameters<typeof updateUser>[1], question?: string) {
    if (question && !window.confirm(question)) return
    run(() => updateUser(user.id, change))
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
      {busy && <span role="status" className="text-gray-600 dark:text-gray-400">Saving...</span>}
    </div>
  )
}
