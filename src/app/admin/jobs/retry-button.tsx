'use client'
import { useAction } from '@/components/use-action'
import { retryJob } from '../actions'

export function RetryButton({ kind, id }: { kind: 'webhook' | 'email'; id: string }) {
  const [busy, run] = useAction()
  return (
    <button type="button" disabled={busy} className="mt-2 text-sm underline disabled:opacity-50"
      onClick={() => run(() => retryJob(kind, id))}>
      {busy ? 'Sending...' : 'Send again'}
    </button>
  )
}
