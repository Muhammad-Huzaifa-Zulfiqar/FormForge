import { afterEach, describe, it, expect, vi } from 'vitest'
import { isHoneypotTripped, hashIp, verifyRecaptcha } from './spam'

describe('honeypot', () => {
  it('passes when the hidden field is missing or empty', () => {
    expect(isHoneypotTripped({ email: 'a@b.com' })).toBe(false)
    expect(isHoneypotTripped({ _gotcha: '' })).toBe(false)
    expect(isHoneypotTripped({ _gotcha: '   ' })).toBe(false)
  })
  it('flags a filled hidden field', () => {
    expect(isHoneypotTripped({ _gotcha: 'buy cheap pills' })).toBe(true)
  })
})

describe('hashIp', () => {
  it('is deterministic and does not leak the raw IP', () => {
    const h = hashIp('1.2.3.4', 'salt')
    expect(h).toBe(hashIp('1.2.3.4', 'salt'))
    expect(h).not.toContain('1.2.3.4')
    expect(h).not.toBe(hashIp('1.2.3.5', 'salt'))
  })
  it('refuses to run on the live site without a secret salt', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => hashIp('1.2.3.4', '')).toThrow('IP_HASH_SALT')
    vi.unstubAllEnvs()
  })
})

describe('verifyRecaptcha', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const google = (answer: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(answer))

  it('believes Google only', async () => {
    google(async () => Response.json({ success: true }))
    expect(await verifyRecaptcha('token')).toBe(true)
    google(async () => Response.json({ success: 'true' }))
    expect(await verifyRecaptcha('token')).toBe(false)
  })
  it('refuses when there is no token or no usable answer', async () => {
    google(async () => { throw new Error('down') })
    expect(await verifyRecaptcha('token')).toBe(false)
    google(async () => new Response('<html>'))
    expect(await verifyRecaptcha('token')).toBe(false)
    vi.mocked(fetch).mockClear()
    for (const token of [undefined, '', 5, {}]) expect(await verifyRecaptcha(token)).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })
})
