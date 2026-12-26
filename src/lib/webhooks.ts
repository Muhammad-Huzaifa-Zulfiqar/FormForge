import { createHmac } from 'node:crypto'
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import type { SupabaseClient } from '@supabase/supabase-js'

// Owners choose webhook addresses, so without checks one could be aimed at a
// private network (SSRF). Every address outside the public internet is refused.
const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) {
  blocked.addSubnet(address, prefix, 'ipv6')
}
const globalV6 = new net.BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

export function isPublicAddress(ip: string): boolean {
  const family = net.isIP(ip)
  if (family === 4) return !blocked.check(ip, 'ipv4')
  // Only global unicast is accepted, which also excludes IPv4-mapped, loopback and link-local.
  return family === 6 && globalV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6')
}

const NOT_PUBLIC = 'The address is not on the public internet'
const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '')

// Returns the cleaned address, or null when it cannot be used as a webhook.
export function parseTarget(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000 || !URL.canParse(value.trim())) return null
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = hostOf(url)
  return net.isIP(host) && !isPublicAddress(host) ? null : url.href
}

// Used by the socket itself, so the address that was checked is the one connected to.
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new Error(NOT_PUBLIC), '')
    }
    if (options.all) return callback(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

export const sign = (secret: string, timestamp: number | string, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')

type Message = { url: string; secret: string; deliveryId: string; payload: unknown }

// Posts signed JSON and resolves with the status code. Redirects are not followed.
// allowPrivate is for tests only: it permits http and local addresses.
export function sendWebhook(
  { url, secret, deliveryId, payload }: Message,
  { allowPrivate = false, timeoutMs = 8000 } = {}
): Promise<number> {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    if (!allowPrivate) {
      if (target.protocol !== 'https:') return reject(new Error('The address must start with https://'))
      // Node skips the lookup for plain IP addresses, so check those here.
      if (net.isIP(hostOf(target)) && !isPublicAddress(hostOf(target))) return reject(new Error(NOT_PUBLIC))
    }
    const body = JSON.stringify(payload)
    const timestamp = Math.floor(Date.now() / 1000)
    const req = (target.protocol === 'https:' ? https : http).request(target, {
      method: 'POST',
      agent: false,
      lookup: allowPrivate ? undefined : publicLookup,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'FormForge-Webhook/1.0',
        'X-FormForge-Delivery': deliveryId,
        'X-FormForge-Timestamp': String(timestamp),
        'X-FormForge-Signature': `sha256=${sign(secret, timestamp, body)}`,
      },
    }, (res) => {
      res.destroy() // The response body is never read or shown.
      resolve(res.statusCode ?? 0)
    })
    req.on('error', (error) => reject(error.name === 'AbortError' || error.name === 'TimeoutError' ? new Error('No answer in time') : error))
    req.end(body)
  })
}

type Claimed = {
  delivery_id: string; attempt: number; target_url: string; secret: string; form_id: string; form_name: string
  submission_id: string; submitted_at: string; data: unknown; files: unknown
}
const BATCH = 20

// Sends everything that is due. Safe to run in several places at once, because
// the database hands each delivery to one caller only (sql/webhooks.sql).
export async function deliverDue(db: SupabaseClient, send = sendWebhook): Promise<number> {
  let sent = 0
  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc('claim_webhook_deliveries', { p_limit: BATCH })
    if (error) {
      console.error('claim_webhook_deliveries failed:', error.code, error.message)
      return sent
    }
    const due = (data ?? []) as Claimed[]
    await Promise.all(due.map(async (d) => {
      let status: number | null = null
      let problem: string | null = null
      try {
        status = await send({
          url: d.target_url,
          secret: d.secret,
          deliveryId: d.delivery_id,
          payload: {
            event: 'submission.created',
            form: { id: d.form_id, name: d.form_name },
            submission: { id: d.submission_id, created_at: d.submitted_at, data: d.data, files: d.files },
          },
        })
        if (status < 200 || status > 299) problem = `The address answered ${status}`
      } catch (e) {
        problem = e instanceof Error ? e.message : 'Could not send'
      }
      const { error } = await db.rpc('finish_webhook_delivery', {
        p_delivery_id: d.delivery_id, p_attempt: d.attempt, p_status_code: status, p_error: problem,
      })
      if (error) console.error('finish_webhook_delivery failed:', error.code, error.message)
    }))
    sent += due.length
    if (due.length < BATCH) break
  }
  return sent
}
