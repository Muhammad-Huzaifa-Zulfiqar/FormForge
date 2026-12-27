import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'

const PAGES = [['/admin', 'Overview'], ['/admin/users', 'Users'], ['/admin/jobs', 'Failed jobs'], ['/admin/audit', 'Audit log']]

// Drawn only after requireAdmin(), so visitors without the role never see it.
export function Shell({ current, children }: { current: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <Link href="/dashboard" className="tap text-sm underline">Back to my forms</Link>
      <h1 className="mt-3 text-2xl font-semibold">Admin portal</h1>
      <nav aria-label="Admin pages" className="mt-5 mb-6 flex flex-wrap gap-x-5 gap-y-2 border-b text-sm">
        {PAGES.map(([href, name]) => (
          <Link key={href} href={href} aria-current={href === current ? 'page' : undefined}
            className={href === current ? '-mb-px border-b-2 border-current pb-2 font-medium' : 'pb-2 text-gray-500'}>
            {name}
          </Link>
        ))}
      </nav>
      {children}
    </main>
  )
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-5xl p-4 text-sm text-gray-500 sm:p-6">Loading...</main>}>
      {children}
    </Suspense>
  )
}

export function Pages({ page, total, size, href }: { page: number; total: number; size: number; href: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / size))
  if (last === 1 && page === 1) return null
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center gap-4 text-sm">
      {page > 1 && <Link href={href(Math.min(page - 1, last))} className="underline">Newer</Link>}
      <span className="text-gray-500">Page {page} of {last}</span>
      {page < last && <Link href={href(page + 1)} className="underline">Older</Link>}
    </nav>
  )
}
