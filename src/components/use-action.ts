'use client'
import { useTransition } from 'react'
import { unstable_rethrow } from 'next/navigation'
import type { Result } from '@/lib/result'
import { toast } from './toaster'

// Runs a server action and shows its answer as a toast.
export function useAction() {
  const [busy, start] = useTransition()
  function run(call: () => Promise<Result>, onSuccess?: () => void) {
    start(async () => {
      try {
        const result = await call()
        toast(result)
        if (result.ok) onSuccess?.()
      } catch (error) {
        unstable_rethrow(error) // redirects, for example to the login page
        toast({ ok: false, text: 'That did not work. Reload the page and try again.' })
      }
    })
  }
  return [busy, run] as const
}
