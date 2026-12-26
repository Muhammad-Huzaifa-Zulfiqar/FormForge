export function hostnameOf(value: unknown): string | null {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  return /^https?:$/.test(url.protocol) ? url.hostname : null
}

// Where to send the visitor afterwards. Only the form's own site is allowed: its
// allowed_domain or, when none is set, the site that sent the form. Anything else
// would let strangers use our address to forward people to their pages.
export function safeRedirect(
  target: unknown,
  allowedDomain: string | null,
  source: string | null
): string | null {
  const host = hostnameOf(target)
  if (!host) return null
  return host === (allowedDomain || hostnameOf(source)) ? String(target) : null
}
