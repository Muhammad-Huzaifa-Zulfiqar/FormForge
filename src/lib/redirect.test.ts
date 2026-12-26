import { describe, it, expect } from 'vitest'
import { safeRedirect } from './redirect'

describe('safeRedirect', () => {
  it('allows the domain the owner set, and only that one', () => {
    expect(safeRedirect('https://shop.example/thanks', 'shop.example', null)).toBe('https://shop.example/thanks')
    expect(safeRedirect('https://evil.example/', 'shop.example', 'https://evil.example/')).toBeNull()
    expect(safeRedirect('https://shop.example.evil.example/', 'shop.example', null)).toBeNull()
    expect(safeRedirect('https://shop.example@evil.example/', 'shop.example', null)).toBeNull()
  })
  it('falls back to the site that sent the form', () => {
    expect(safeRedirect('https://a.example/ok', null, 'https://a.example/contact')).toBe('https://a.example/ok')
    expect(safeRedirect('https://evil.example/', null, 'https://a.example/contact')).toBeNull()
    expect(safeRedirect('https://evil.example/', null, null)).toBeNull()
    expect(safeRedirect('https://evil.example/', null, 'null')).toBeNull()
  })
  it('refuses anything that is not a web address', () => {
    for (const bad of ['javascript:alert(1)', '//evil.example', '/thanks', '', undefined, 5]) {
      expect(safeRedirect(bad, null, 'https://a.example')).toBeNull()
    }
  })
})
