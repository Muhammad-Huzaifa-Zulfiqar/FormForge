'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAction } from '@/components/use-action'
import { remove } from './actions'

export function DeleteForm({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [typed, setTyped] = useState('')
  const [busy, run] = useAction()
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault()
      run(() => remove(id, typed), () => router.replace('/dashboard'))
    }}>
      <label className="flex flex-col gap-1 text-sm">
        <span className="break-words">Type <strong>{name}</strong> to confirm</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off"
          spellCheck={false} className="w-full rounded border p-2" />
      </label>
      <button disabled={busy || plain(typed) !== plain(name)}
        className="self-start rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50">
        {busy ? 'Deleting...' : 'Delete form'}
      </button>
    </form>
  )
}
