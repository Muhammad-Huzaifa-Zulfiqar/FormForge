'use client'
import { useState, type KeyboardEvent } from 'react'
import { axisTicks, dayLabel } from '@/lib/chart'

type Series = { name: string; color: string; values: number[] }

// One stacked column per day. Point at a day, or use the arrow keys, to read it.
export function DayChart({ title, days, series, empty }: { title: string; days: string[]; series: Series[]; empty: string }) {
  const [active, setActive] = useState<number | null>(null)
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0))
  const ticks = axisTicks(Math.max(...totals))
  const top = ticks[ticks.length - 1]
  const last = days.length - 1
  const show = active !== null && active <= last ? active : null
  const read = (i: number) => `${dayLabel(days[i], true)}: ${series.map((s) => `${s.values[i]} ${s.name.toLowerCase()}`).join(', ')}`

  function onKeyDown(e: KeyboardEvent) {
    const from = show ?? last
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[e.key]
    if (e.key === 'Escape') setActive(null)
    if (to === undefined) return
    e.preventDefault()
    setActive(Math.min(last, Math.max(0, to)))
  }

  return (
    <section className="rounded border p-4">
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-1 flex gap-4 text-xs text-gray-600 dark:text-gray-400">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-xs" style={{ background: s.color }} />{s.name}
          </li>
        ))}
      </ul>

      {totals.every((t) => t === 0) ? <p className="py-12 text-center text-sm text-gray-500">{empty}</p> : (
        <div className="mt-5 grid grid-cols-[auto_1fr] gap-x-2 text-xs text-gray-600 tabular-nums dark:text-gray-400">
          <div aria-hidden className="relative h-48 min-w-6">
            {/* Takes up the width of the widest number */}
            <span className="invisible">{top.toLocaleString('en')}</span>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{t.toLocaleString('en')}</span>
            ))}
          </div>
          <div className="relative h-48 rounded-xs" tabIndex={0} role="slider" aria-label={`${title}, by day`} aria-orientation="horizontal"
            aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={(show ?? last) + 1} aria-valuetext={read(show ?? last)}
            onKeyDown={onKeyDown} onFocus={() => setActive((i) => i ?? last)} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
            {ticks.map((t) => (
              <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? 'border-[#c2c2c2] dark:border-[#474747]' : 'border-[#e7e7e7] dark:border-[#303030]'}`} style={{ bottom: `${(t / top) * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {days.map((day, i) => (
                <div key={day} className="flex h-full min-w-0 flex-1 justify-center px-px" onPointerMove={() => setActive(i)} onPointerDown={() => setActive(i)}>
                  <div className={`flex h-full w-full max-w-6 flex-col-reverse gap-0.5 ${show !== null && show !== i ? 'opacity-50' : ''}`}>
                    {series.map((s, n) => {
                      if (s.values[i] === 0) return null
                      const isTop = series.slice(n + 1).every((above) => above.values[i] === 0)
                      return <div key={s.name} className={isTop ? 'rounded-t-sm' : ''} style={{ height: `${(s.values[i] / top) * 100}%`, background: s.color }} />
                    })}
                  </div>
                </div>
              ))}
            </div>
            {show !== null && (
              <div className="pointer-events-none absolute -top-2 z-10 w-36 rounded border bg-background p-2 text-foreground shadow-md"
                style={{ left: `clamp(0px, calc(${((show + 0.5) / days.length) * 100}% - 4.5rem), calc(100% - 9rem))` }}>
                <div className="mb-1 text-gray-600 dark:text-gray-400">{dayLabel(days[show])}</div>
                {series.map((s) => (
                  <div key={s.name} className="flex items-center gap-1.5">
                    <span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} />
                    <strong>{s.values[show].toLocaleString('en')}</strong> {s.name.toLowerCase()}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div />
          <div aria-hidden className="mt-1.5 flex justify-between">
            {[...new Set([0, Math.floor(last / 2), last])].map((i) => <span key={i}>{dayLabel(days[i])}</span>)}
          </div>
        </div>
      )}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-gray-600 dark:text-gray-400">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full tabular-nums">
            <thead><tr className="text-left"><th className="py-1">Day</th>{series.map((s) => <th key={s.name} className="py-1 text-right">{s.name}</th>)}</tr></thead>
            <tbody>
              {days.map((day, i) => (
                <tr key={day} className="border-t">
                  <td className="py-1">{dayLabel(day)}</td>
                  {series.map((s) => <td key={s.name} className="py-1 text-right">{s.values[i].toLocaleString('en')}</td>)}
                </tr>
              )).reverse()}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
