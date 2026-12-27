'use client'
import { useSyncExternalStore } from 'react'
import type { Result } from '@/lib/result'

type Toast = Result & { id: number }
const SHOW_MS = 6000

let current: Toast | null = null
let lastId = 0
const listeners = new Set<() => void>()

function set(next: Toast | null) {
  current = next
  listeners.forEach((tell) => tell())
}

// Only the newest one is shown, so an old problem never stands next to a later success.
// Good news leaves by itself. A problem stays until the user closes it.
export function toast({ ok, text }: Result) {
  const id = ++lastId
  set({ id, ok, text })
  if (ok) setTimeout(() => { if (current?.id === id) set(null) }, SHOW_MS)
}

function subscribe(tell: () => void) {
  listeners.add(tell)
  return () => { listeners.delete(tell) }
}

// Lives in the root layout, so a toast stays visible when the page changes.
export function Toaster() {
  const shown = useSyncExternalStore(subscribe, () => current, () => null)
  return (
    <div role="region" aria-label="Notifications" aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 sm:left-auto sm:w-96">
      {shown && (
        <div key={shown.id} className={'pointer-events-auto flex items-center justify-between gap-3 rounded px-3 py-1 text-sm shadow-lg sm:py-3 '
          + (shown.ok ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'bg-red-700 text-white')}>
          <span className="min-w-0 break-words">{shown.text}</span>
          <button type="button" onClick={() => set(null)} className="shrink-0 underline">Close</button>
        </div>
      )}
    </div>
  )
}
