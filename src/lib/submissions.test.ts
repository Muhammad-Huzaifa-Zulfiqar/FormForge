import { describe, expect, it } from 'vitest'
import { applyFilters, csvLines, parseFilters, parseIds, parsePage, toQuery, type ExportRow } from './submissions'

const none = { view: 'inbox', q: '', from: '', to: '' } as const
// Writes down the calls instead of asking a database.
const calls = (filters: Parameters<typeof applyFilters>[1]) => {
  const log: unknown[][] = []
  const query: object = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => { log.push([name, ...args]); return query } })
  applyFilters(query, filters)
  return log
}

describe('filters', () => {
  it('reads the address and ignores nonsense', () => {
    expect(parseFilters({})).toEqual(none)
    expect(parseFilters({ view: 'x', q: ['  ada ', 'b'], from: '2026-13-01', to: 'today' })).toEqual({ ...none, q: 'ada' })
    expect(parseFilters({ view: 'spam', from: '2026-12-01', to: '2026-12-27' })).toEqual({ view: 'spam', q: '', from: '2026-12-01', to: '2026-12-27' })
    expect(parseFilters({ q: 'x'.repeat(500) }).q).toHaveLength(100)
    expect(['', '0', '-1', '1.5', 'x', '3', '1e99'].map((page) => parsePage({ page }))).toEqual([1, 1, 1, 1, 1, 3, 1])
  })
  it('writes an address that reads back the same', () => {
    expect(toQuery(none)).toBe('')
    const f = { view: 'all', q: 'a&b=c é', from: '2026-12-01', to: '' } as const
    expect(parseFilters(Object.fromEntries(new URLSearchParams(toQuery(f))))).toEqual(f)
    expect(toQuery(none, { page: '2' })).toBe('?page=2')
  })
  it('turns the filters into database conditions', () => {
    expect(calls(none)).toEqual([['not', 'is_spam', 'is', true]])
    expect(calls({ ...none, view: 'all' })).toEqual([])
    // Whole days in Pakistan time, the last one included.
    expect(calls({ view: 'spam', q: '', from: '2026-12-01', to: '2026-12-31' })).toEqual([
      ['eq', 'is_spam', true],
      ['gte', 'created_at', '2026-11-30T19:00:00.000Z'],
      ['lt', 'created_at', '2026-12-31T19:00:00.000Z'],
    ])
    expect(calls({ ...none, view: 'all', q: '50%  a_b\\ *' })).toEqual([
      ['ilike', 'search_text', '%50\\%%'], ['ilike', 'search_text', '%a\\_b\\\\%'], ['ilike', 'search_text', '%_%'],
    ])
  })
  it('accepts real ids only, once each and one page at most', () => {
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    expect(parseIds([id(1), id(1), 'x', 5, null, `${id(2)},x`])).toEqual([id(1)])
    expect(parseIds('x')).toEqual([])
    expect(parseIds(Array.from({ length: 99 }, (_, i) => id(i)))).toHaveLength(25)
  })
})

describe('csvLines', () => {
  const row = (over: Partial<ExportRow>): ExportRow => ({ data: {}, is_spam: false, spam_score: 0, created_at: '2026-12-26T20:30:05Z', files: [], ...over })
  it('gives every field a column', () => {
    const text = [...csvLines([
      row({ data: { name: 'Zoë', 'a,b': 'say "hi"\nbye' }, files: [{ filename: 'cv.pdf' }, { filename: 'b.png' }] }),
      row({ data: { tags: ['x', 1], name: null }, is_spam: true, spam_score: null }),
      row({ data: null }),
    ])].join('')
    expect(text).toBe(
      '\ufeffReceived (Pakistan time),Type,Spam score,name,"a,b",tags,Files\r\n' +
      '2026-12-27 01:30:05,Message,0,Zoë,"say ""hi""\nbye",,cv.pdf; b.png\r\n' +
      '2026-12-27 01:30:05,Spam,,,,"[""x"",1]",\r\n' +
      '2026-12-27 01:30:05,Message,0,,,,\r\n')
  })
  it('never lets a visitor put a formula in the file', () => {
    const data = { '=cmd()': '=1+1', b: '+92 300', c: '-1', d: '@x', e: ' =1', f: '\t=1', g: 'a=1' }
    const [head, line] = [...csvLines([row({ data })])]
    expect(head).toContain("'=cmd()")
    expect(line.split(',').slice(3, 10)).toEqual(["'=1+1", "'+92 300", "'-1", "'@x", "' =1", "'\t=1", 'a=1'])
  })
})
