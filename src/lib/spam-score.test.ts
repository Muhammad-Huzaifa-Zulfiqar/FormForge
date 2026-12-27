import { describe, expect, it } from 'vitest'
import { SPAM_THRESHOLD, scoreMessage } from './spam-score'

const UA = 'Mozilla/5.0'
const score = (data: Record<string, unknown>, ua: string | null = UA) => scoreMessage(data, ua)

describe('scoreMessage', () => {
  it('lets normal messages through', () => {
    for (const data of [
      {},
      { name: 'Ada', email: 'ada@example.com', message: 'Could I get a quote for a 6-page site?' },
      { message: 'I am a specialist and a socialist, see my backlinksaver tool' },
      { name: 'Zoë', message: 'My work: https://a.example https://b.example www.c.example' },
      { name: 'محمد', message: 'السلام علیکم، مجھے ویب سائٹ چاہیے' },
      { rating: 5, tags: ['a', 'b'], extra: null, nested: { ok: true } },
    ]) expect(score(data).score, JSON.stringify(data)).toBeLessThan(SPAM_THRESHOLD)
    expect(score({ message: 'I am a specialist' })).toEqual({ score: 0, reasons: [] })
  })
  it('catches typical spam and says why', () => {
    const spam = score({ message: 'CHEAP SEO SERVICES CLICK HERE' })
    expect(spam).toEqual({ score: 50, reasons: ['Common spam phrases: seo services, click here'] })
    expect(score({ name: 'Win https://x.example', message: 'https://y.example' }).reasons).toEqual(['Contains 2 links', 'Link in a name field'])
    for (const data of [
      { message: 'http://a.co http://b.co http://c.co http://d.co http://e.co' },
      { message: '<a href="http://a.co">x</a> casino' },
      { message: '[url=http://a.co]x[/url] buy\nnow' },
      { tags: ['online casino', 'payday loan'] },
    ]) expect(score(data).score, JSON.stringify(data)).toBeGreaterThanOrEqual(SPAM_THRESHOLD)
  })
  it('counts weak signs without blocking on one alone', () => {
    expect(score({ email: 'x@Mailinator.com.' })).toEqual({ score: 30, reasons: ['Throwaway email address'] })
    expect(score({ email: 'x@notmailinator.com' }).score).toBe(0)
    expect(score({ m: 'HELLO THIS IS A VERY LOUD MESSAGE TO YOU' }).reasons).toEqual(['Mostly capital letters'])
    expect(score({ m: 'wow!!!!!!!!!!' }).reasons).toEqual(['The same character repeated many times'])
    expect(score({ m: 'hi' }, null)).toEqual({ score: 20, reasons: ['Not sent by a normal browser'] })
  })
  it('never goes over 100', () => {
    const all = 'casino viagra cialis http://a.co http://a.co http://a.co http://a.co http://a.co <a href=x> aaaaaaaaaaaa x@yopmail.com'
    expect(score({ name: all }, null).score).toBe(100)
  })
  it('stays fast on messages built to be slow', () => {
    const n = 1_000_000
    const start = performance.now()
    for (const m of ['<a '.repeat(n), '@'.repeat(n), 'a.'.repeat(n), '@a.'.repeat(n), 'http://'.repeat(n), 'buy '.repeat(n), 'ab'.repeat(n)]) {
      score({ name: m })
    }
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
