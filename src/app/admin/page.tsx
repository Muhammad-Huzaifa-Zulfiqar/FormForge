import Link from 'next/link'
import { connection } from 'next/server'
import { requireAdmin, type Overview } from '@/lib/admin'
import { DayChart } from './day-chart'
import { Loading, Shell } from './shell'

type Props = { searchParams: Promise<{ days?: string | string[] }> }
const RANGES = [7, 30, 90]
const number = (n: number) => n.toLocaleString('en')
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : 'None yet')

async function OverviewContent({ searchParams }: Props) {
  await connection()
  const { supabase } = await requireAdmin()
  const asked = Number((await searchParams).days)
  const range = RANGES.includes(asked) ? asked : 30
  const { data, error } = await supabase.rpc('admin_overview', { p_days: range })
  if (error) throw new Error(`Could not load the overview: ${error.message}`)
  const o = data as Overview

  const sum = (key: 'messages' | 'spam' | 'delivered' | 'failed') => o.days.reduce((total, d) => total + d[key], 0)
  const [messages, spam, delivered, failed] = [sum('messages'), sum('spam'), sum('delivered'), sum('failed')]
  const tiles = [
    { label: 'Messages', value: number(messages), note: `${number(o.forms)} forms in total` },
    { label: 'Caught as spam', value: percent(spam, messages + spam), note: `${number(spam)} of ${number(messages + spam)} received` },
    { label: 'Webhook attempts that worked', value: percent(delivered, delivered + failed), note: `${number(delivered)} of ${number(delivered + failed)} attempts` },
    { label: 'Users', value: number(o.users), note: `${number(o.new_users)} new${o.suspended ? `, ${number(o.suspended)} suspended` : ''}` },
  ]
  const days = o.days.map((d) => d.day)

  return (
    <Shell current="/admin">
      <nav aria-label="Period" className="mb-4 flex gap-2 text-sm">
        {RANGES.map((n) => (
          <Link key={n} href={n === 30 ? '/admin' : `/admin?days=${n}`} aria-current={n === range ? 'true' : undefined}
            className={`rounded border px-3 py-1 ${n === range ? 'bg-black text-white dark:bg-white dark:text-black' : ''}`}>
            Last {n} days
          </Link>
        ))}
      </nav>

      <dl className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="flex flex-col rounded border p-4">
            <dt className="text-sm text-gray-600 dark:text-gray-400">{t.label}</dt>
            <dd className="mt-auto pt-1">
              <div className="text-2xl font-semibold">{t.value}</div>
              <div className="text-xs text-gray-600 dark:text-gray-400">{t.note}</div>
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <DayChart title="Messages received" days={days} empty="No messages in this period."
          series={[
            { name: 'Messages', color: 'var(--chart-messages)', values: o.days.map((d) => d.messages) },
            { name: 'Spam', color: 'var(--chart-spam)', values: o.days.map((d) => d.spam) },
          ]} />
        <DayChart title="Webhook attempts" days={days} empty="No webhooks sent in this period."
          series={[
            { name: 'Delivered', color: 'var(--chart-delivered)', values: o.days.map((d) => d.delivered) },
            { name: 'Failed', color: 'var(--chart-failed)', values: o.days.map((d) => d.failed) },
          ]} />
      </div>

      <h2 className="mt-8 mb-2 font-semibold">Right now</h2>
      <ul className="flex flex-col gap-1 text-sm">
        <li>{number(o.waiting_jobs)} webhooks and emails waiting to be sent</li>
        <li>
          {number(o.failed_jobs)} given up after 5 attempts
          {o.failed_jobs > 0 && <> (<Link href="/admin/jobs" className="underline">see them</Link>)</>}
        </li>
        <li>{(o.file_bytes / 1024 / 1024).toFixed(1)} MB of attached files stored</li>
      </ul>
    </Shell>
  )
}

export default function AdminOverviewPage(props: Props) {
  return <Loading><OverviewContent {...props} /></Loading>
}
