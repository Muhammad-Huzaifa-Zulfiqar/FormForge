'use client'
import { useState, useTransition } from 'react'
import { retryJob, type Result } from '../actions'

export function RetryButton({ kind, id }: { kind: 'webhook' | 'email'; id: string }) {
  const [busy, start] = useTransition()
  const [result, setResult] = useState<Result | null>(null)
  return (
    <div className="mt-2 flex items-center gap-3 text-sm">
      <button type="button" disabled={busy} className="underline disabled:opacity-50"
        onClick={() => start(async () => {
          try {
            setResult(await retryJob(kind, id))
          } catch {
            setResult({ ok: false, text: 'That did not work. Reload the page and try again.' })
          }
        })}>
        {busy ? 'Sending...' : 'Send again'}
      </button>
      <span role="status">{!busy && result?.text}</span>
    </div>
  )
}
