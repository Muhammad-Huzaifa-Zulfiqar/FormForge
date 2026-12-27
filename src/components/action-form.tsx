'use client'
import type { ReactNode } from 'react'
import type { Result } from '@/lib/result'
import { useAction } from './use-action'

type Props = { action: (data: FormData) => Promise<Result>; clear?: boolean; className?: string; children: ReactNode }

// A form whose answer appears as a toast. After a problem it keeps what the user typed,
// which a plain `action` would clear. The empty `action` lets React hold on to a form
// that is sent before the page has finished loading.
export function ActionForm({ action, clear = false, className, children }: Props) {
  const [, run] = useAction()
  return (
    <form className={className} action={() => {}} onSubmit={(e) => {
      e.preventDefault()
      const form = e.currentTarget
      const data = new FormData(form)
      run(() => action(data), () => { if (clear) form.reset() })
    }}>
      {children}
    </form>
  )
}
