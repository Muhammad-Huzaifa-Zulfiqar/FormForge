'use client'
import { useFormStatus } from 'react-dom'

// Turns itself off while the form is being sent, so a second click does nothing.
export function SubmitButton({ children, busy, className }: { children: string; busy: string; className: string }) {
  const { pending } = useFormStatus()
  return (
    <button disabled={pending} aria-busy={pending} className={`${className} disabled:opacity-50`}>
      {pending ? busy : children}
    </button>
  )
}
