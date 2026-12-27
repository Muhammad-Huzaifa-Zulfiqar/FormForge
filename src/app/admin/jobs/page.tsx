import { connection } from 'next/server'
import { dateTime, requireAdmin, type FailedJob } from '@/lib/admin'
import { Loading, Shell } from '../shell'
import { RetryButton } from './retry-button'

async function JobsContent() {
  await connection()
  const { supabase } = await requireAdmin()
  const { data, error } = await supabase.rpc('admin_failed_jobs')
  if (error) throw new Error(`Could not load the failed jobs: ${error.message}`)
  const jobs = data as FailedJob[]

  return (
    <Shell current="/admin/jobs">
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Webhooks and email alerts that failed 5 times. The newest 50 are shown. Of a webhook address,
        you only see the website, because the rest can contain a password.
      </p>
      <ul className="flex flex-col gap-3">
        {jobs.map((j) => (
          <li key={j.id} className="rounded border p-4 text-sm">
            <div className="font-medium break-all">{j.kind === 'email' ? 'Email alert' : `Webhook to ${j.sent_to}`}</div>
            <div className="mt-1 break-words text-gray-600 dark:text-gray-400">
              Form &quot;{j.form_name}&quot; of {j.owner_email ?? 'an unknown user'}, {dateTime(j.created_at)}
            </div>
            {j.last_error && <div className="mt-1 break-words">{j.last_error} ({j.attempts} of 5 attempts)</div>}
            <RetryButton kind={j.kind} id={j.id} />
          </li>
        ))}
        {jobs.length === 0 && <li className="text-sm text-gray-500">Nothing has failed.</li>}
      </ul>
    </Shell>
  )
}

export default function AdminJobsPage() {
  return <Loading><JobsContent /></Loading>
}
