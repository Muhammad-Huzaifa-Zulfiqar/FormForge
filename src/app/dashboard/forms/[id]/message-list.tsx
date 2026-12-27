'use client'
import { useState, type ReactNode } from 'react'
import { useAction } from '@/components/use-action'
import { changeMessages } from './actions'

type Message = { id: string; spam: boolean; content: ReactNode }

const DONE = { spam: 'marked as spam', not_spam: 'moved to the inbox', delete: 'deleted' }
const many = (n: number) => `${n} message${n === 1 ? '' : 's'}`

export function MessageList({ messages, exportPath }: { messages: Message[]; exportPath: string }) {
  const [ticked, setTicked] = useState<string[]>([])
  const [busy, run] = useAction()
  // Forget ticks of messages that are no longer on the page.
  const chosen = messages.filter((m) => ticked.includes(m.id))
  const ids = chosen.map((m) => m.id)

  function change(action: keyof typeof DONE, on: string[]) {
    if (action === 'delete' && !confirm(`Delete ${many(on.length)} and any attached files? This cannot be undone.`)) return
    run(async () => {
      const problem = await changeMessages(action, on)
      return problem ? { ok: false, text: problem } : { ok: true, text: `${many(on.length)} ${DONE[action]}.` }
    }, () => { if (on === ids) setTicked([]) })
  }

  const link = 'underline disabled:opacity-50'
  return (
    <>
      <div className="mb-3 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="tap gap-2">
          <input type="checkbox" checked={ids.length === messages.length}
            onChange={(e) => setTicked(e.target.checked ? messages.map((m) => m.id) : [])} />
          {ids.length ? `${ids.length} selected` : 'Select all on this page'}
        </label>
        {ids.length > 0 && (
          <>
            {chosen.some((m) => !m.spam) && <button disabled={busy} className={link} onClick={() => change('spam', ids)}>Mark as spam</button>}
            {chosen.some((m) => m.spam) && <button disabled={busy} className={link} onClick={() => change('not_spam', ids)}>Not spam</button>}
            {/* A plain link: this address starts a download, so it must not be prefetched. */}
            <a href={`${exportPath}?ids=${ids.join(',')}`} className="tap underline">Export selected</a>
            <button disabled={busy} className={`${link} text-red-600`} onClick={() => change('delete', ids)}>Delete</button>
          </>
        )}
        {busy && <span role="status" className="text-gray-500">Working...</span>}
      </div>

      <ul className="flex flex-col gap-3">
        {messages.map((m, i) => (
          <li key={m.id} className={'flex gap-3 rounded border p-3 ' + (m.spam ? 'border-red-500' : '')}>
            <input type="checkbox" aria-label={`Select message ${i + 1}`} className="mt-0.5 self-start" checked={ids.includes(m.id)}
              onChange={(e) => setTicked(e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id))} />
            <div className="min-w-0 flex-1">
              {m.content}
              <div className="mt-2 text-right text-xs text-gray-500">
                <button disabled={busy} className={link} onClick={() => change(m.spam ? 'not_spam' : 'spam', [m.id])}>
                  {m.spam ? 'Not spam' : 'Mark as spam'}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
