import { createHash } from 'crypto'

export const HONEYPOT_FIELD = '_gotcha'

// Real users never see this hidden field, so any value means a bot filled it in.
export function isHoneypotTripped(body: Record<string, unknown>): boolean {
  const v = body[HONEYPOT_FIELD]
  return v !== undefined && v !== null && String(v).trim() !== ''
}

// Store a salted hash instead of the raw IP (privacy + still usable for rate limiting).
export function hashIp(ip: string, salt = process.env.IP_HASH_SALT): string {
  if (!salt) {
    // With a publicly known salt, hashes could be turned back into IP addresses.
    if (process.env.NODE_ENV === 'production') throw new Error('IP_HASH_SALT is not set')
    salt = 'dev-salt'
  }
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex')
}

export async function verifyRecaptcha(token: unknown): Promise<boolean> {
  if (typeof token !== 'string' || !token) return false
  const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      secret: process.env.RECAPTCHA_SECRET_KEY ?? '',
      response: token,
    }),
  }).catch(() => null) // Google did not answer, so the visitor is not confirmed.
  const json = await res?.json().catch(() => null)
  return json?.success === true
}
