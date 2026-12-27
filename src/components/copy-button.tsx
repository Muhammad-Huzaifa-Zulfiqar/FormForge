'use client'
import { toast } from './toaster'

export function CopyButton({ text, what }: { text: string; what: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast({ ok: true, text: `${what} copied.` })
    } catch {
      toast({ ok: false, text: 'Your browser did not allow copying. Select the text instead.' })
    }
  }
  return <button type="button" onClick={copy} aria-label={`Copy ${what.toLowerCase()}`} className="shrink-0 text-sm underline">Copy</button>
}
