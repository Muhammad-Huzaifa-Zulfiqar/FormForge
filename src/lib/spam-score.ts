// Gives a message 0 to 100 spam points. Every rule adds a reason in plain words,
// so an owner can always see why something was filtered.

export const SPAM_THRESHOLD = 50
export const TRAP_REASON = 'The hidden trap field was filled in'

const PHRASES = [
  'buy now', 'casino', 'viagra', 'cialis', 'crypto investment', 'guaranteed income', 'make money fast',
  'work from home and earn', 'seo services', 'rank your website', 'backlinks', 'payday loan', 'free gift card',
  'click here', 'limited time offer', 'earn extra cash', 'forex signals', 'online pharmacy', 'adult dating',
]
// Whole words only: "specialist" contains "cialis".
const PHRASE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PHRASES.join('|').replaceAll(' ', '\\s')})(?![\\p{L}\\p{N}])`, 'giu')
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi
const LINK_MARKUP = /<a\s[^>]{0,200}href|\[url[=\]]/i
const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'yopmail.com', 'trashmail.com',
  'sharklasers.com', 'throwawaymail.com', 'getnada.com', 'temp-mail.org',
])

const HALF = 10_000 // Read the start and end of very long messages, to stay fast.
const shorten = (s: string) => (s.length > 2 * HALF ? `${s.slice(0, HALF)}\n${s.slice(-HALF)}` : s)
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '')

export function scoreMessage(data: Record<string, unknown>, userAgent: string | null): { score: number; reasons: string[] } {
  const reasons: string[] = []
  let score = 0
  const add = (points: number, reason: string) => { score += points; reasons.push(reason) }

  const fields = Object.entries(data).map(([key, value]) => [key, show(value)])
  const text = shorten(fields.map(([, value]) => value).join('\n'))

  const links = text.match(LINK)?.length ?? 0
  if (links >= 5) add(50, `Contains ${links} links`)
  else if (links >= 2) add(20, `Contains ${links} links`)
  else if (links === 1) add(5, 'Contains a link')

  if (LINK_MARKUP.test(text)) add(40, 'Contains HTML or BBCode link code')

  const phrases = [...new Set((text.match(PHRASE) ?? []).map((p) => p.toLowerCase().replace(/\s/g, ' ')))]
  if (phrases.length) add(Math.min(phrases.length * 25, 75), `Common spam phrases: ${phrases.slice(0, 3).join(', ')}`)

  if (fields.some(([key, value]) => /name/i.test(key) && /https?:\/\/|www\./i.test(shorten(value)))) add(40, 'Link in a name field')

  const letters = text.replace(/[^a-z]/gi, '')
  if (letters.length > 30 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7) add(15, 'Mostly capital letters')

  if (/([^\s])\1{9}/.test(text)) add(15, 'The same character repeated many times')

  const domains = [...text.toLowerCase().matchAll(/@([a-z0-9.-]+)/g)].map((m) => m[1].replace(/\.+$/, ''))
  if (domains.some((d) => DISPOSABLE.has(d))) add(30, 'Throwaway email address')

  if (!userAgent) add(20, 'Not sent by a normal browser')

  return { score: Math.min(score, 100), reasons }
}
