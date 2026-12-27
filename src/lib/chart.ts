// Round numbers for a chart axis: 0 up to at least the highest value, in at most 5 steps.
export function axisTicks(highest: number): number[] {
  const rough = Math.max(1, highest) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 10 * power)
  const count = Math.max(1, Math.ceil(highest / step))
  return Array.from({ length: count + 1 }, (_, i) => i * step)
}

// "2026-12-27" becomes "27 Dec", or "27 December 2026" in full.
export function dayLabel(day: string, full = false): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', full
    ? { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
