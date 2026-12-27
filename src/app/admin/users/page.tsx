import Form from 'next/form'
import Link from 'next/link'
import { connection } from 'next/server'
import { dateTime, requireAdmin, type Account } from '@/lib/admin'
import { PAGE_SIZE, parsePage } from '@/lib/submissions'
import { Loading, Pages, Shell } from '../shell'
import { UserControls } from './user-controls'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }
const badge = 'rounded px-2 py-0.5 text-xs font-medium text-white'

async function UsersContent({ searchParams }: Props) {
  await connection()
  const { supabase, user: me } = await requireAdmin()
  const params = await searchParams
  const q = (typeof params.q === 'string' ? params.q : '').trim().slice(0, 100)
  const page = parsePage(params)
  const { data, error } = await supabase.rpc('admin_users', { p_search: q, p_page: page })
  if (error) throw new Error(`Could not load the users: ${error.message}`)
  const { users, total } = data as { users: Account[]; total: number }

  return (
    <Shell current="/admin/users">
      <Form action="/admin/users" className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <input key={q} name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search by email" placeholder="Search by email"
          className="min-w-0 flex-1 rounded border p-2 sm:max-w-sm" />
        <button className="rounded bg-black px-4 py-2 text-white dark:bg-white dark:text-black">Search</button>
        {q && <Link href="/admin/users" className="underline">Clear</Link>}
      </Form>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{total.toLocaleString('en')} {total === 1 ? 'user' : 'users'}</p>

      <ul className="flex flex-col gap-3">
        {users.map((u) => (
          <li key={u.id} className="rounded border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium break-all">{u.email ?? 'No email address'}</span>
              {u.id === me.id && <span className="text-sm text-gray-600 dark:text-gray-400">(you)</span>}
              {u.role === 'admin' && <span className={`${badge} bg-blue-700`}>Admin</span>}
              {u.suspended && <span className={`${badge} bg-red-600`}>Suspended</span>}
            </div>
            <div className="mt-1 text-sm text-gray-600 dark:text-gray-400">
              {u.forms} {u.forms === 1 ? 'form' : 'forms'}, {u.used.toLocaleString('en')} of {u.quota.toLocaleString('en')} messages used this month.
              {' '}Joined {dateTime(u.created_at)}. {u.last_sign_in_at ? `Last login ${dateTime(u.last_sign_in_at)}.` : 'Never logged in.'}
            </div>
            <UserControls user={{ id: u.id, email: u.email, role: u.role, suspended: u.suspended, quota: u.quota }} isSelf={u.id === me.id} />
          </li>
        ))}
        {users.length === 0 && <li className="text-sm text-gray-500">No users found.</li>}
      </ul>
      <Pages page={page} total={total} size={PAGE_SIZE} href={(n) => `/admin/users?${new URLSearchParams({ ...(q && { q }), page: String(n) })}`} />
    </Shell>
  )
}

export default function AdminUsersPage(props: Props) {
  return <Loading><UsersContent {...props} /></Loading>
}
