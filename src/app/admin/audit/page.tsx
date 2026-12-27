import { connection } from 'next/server'
import { dateTime, describeDetail, requireAdmin, type AuditEntry } from '@/lib/admin'
import { PAGE_SIZE, parsePage } from '@/lib/submissions'
import { Loading, Pages, Shell } from '../shell'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }
const ACTIONS: Record<string, string> = { 'user.updated': 'Changed the account', 'job.retried': 'Sent again for form' }

async function AuditContent({ searchParams }: Props) {
  await connection()
  const { supabase } = await requireAdmin()
  const page = parsePage(await searchParams)
  const { data, error } = await supabase.rpc('admin_audit_log', { p_page: page })
  if (error) throw new Error(`Could not load the audit log: ${error.message}`)
  const { entries, total } = data as { entries: AuditEntry[]; total: number }

  return (
    <Shell current="/admin/audit">
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Every change made in this portal. Entries cannot be changed or removed from the website.
      </p>
      <ul className="divide-y rounded border text-sm">
        {entries.map((e) => (
          <li key={e.id} className="p-3">
            <div className="flex flex-wrap justify-between gap-x-4">
              <span className="min-w-0 break-words"><strong className="font-medium">{ACTIONS[e.action] ?? e.action}</strong> {e.target}</span>
              <span className="text-gray-600 dark:text-gray-400">{dateTime(e.created_at)}</span>
            </div>
            <div className="mt-0.5 break-words text-gray-600 dark:text-gray-400">
              {describeDetail(e.detail)}. By {e.actor_email ?? 'an unknown admin'}
            </div>
          </li>
        ))}
        {entries.length === 0 && <li className="p-3 text-gray-500">Nothing here yet.</li>}
      </ul>
      <Pages page={page} total={total} size={PAGE_SIZE} href={(n) => `/admin/audit?page=${n}`} />
    </Shell>
  )
}

export default function AdminAuditPage(props: Props) {
  return <Loading><AuditContent {...props} /></Loading>
}
