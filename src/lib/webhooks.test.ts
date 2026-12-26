import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deliverDue, isPublicAddress, parseTarget, sendWebhook, sign } from './webhooks'

describe('address checks', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1',
    'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'nonsense'])(
    'refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false))
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('accepts %s', (ip) => expect(isPublicAddress(ip)).toBe(true))
  it.each(['https://127.0.0.1/', 'https://localhost/', 'https://0x7f.1/', 'https://2130706433/', 'https://[::1]/', 'https://[::ffff:10.0.0.1]/'])(
    'will not connect to %s', async (url) => {
      await expect(sendWebhook({ url, secret: 's', deliveryId: 'd', payload: {} })).rejects.toThrow(/public internet/)
    })
  it('sends over https only', async () => {
    await expect(sendWebhook({ url: 'http://example.com/', secret: 's', deliveryId: 'd', payload: {} })).rejects.toThrow(/https/)
  })
  it('accepts only usable addresses from the owner', () => {
    expect(parseTarget(' https://example.com/hook ')).toBe('https://example.com/hook')
    for (const bad of ['http://example.com', 'https://user:pw@example.com', 'https://10.0.0.1/', 'https://[::1]/', 'ftp://x', 'x', '', null, 5, 'https://e.com/' + 'x'.repeat(2000)]) {
      expect(parseTarget(bad)).toBeNull()
    }
  })
})

describe('sending', () => {
  let server: http.Server
  let url: string
  let answer = 200
  let last = { headers: {} as http.IncomingHttpHeaders, body: '' }
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c)).on('end', () => {
        last = { headers: req.headers, body }
        if (answer) res.writeHead(answer, { location: 'http://127.0.0.1:1/' }).end('ok')
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  })
  afterAll(() => { server.closeAllConnections(); server.close() })
  beforeEach(() => { answer = 200 })
  const message = () => ({ url, secret: 'key', deliveryId: 'd-1', payload: { name: 'Zoë' } })

  it('posts JSON with a signature the receiver can check', async () => {
    expect(await sendWebhook(message(), { allowPrivate: true })).toBe(200)
    expect(JSON.parse(last.body)).toEqual({ name: 'Zoë' })
    expect(last.headers['x-formforge-delivery']).toBe('d-1')
    expect(last.headers['x-formforge-signature']).toBe(`sha256=${sign('key', String(last.headers['x-formforge-timestamp']), last.body)}`)
  })
  it('does not follow redirects', async () => {
    answer = 302
    expect(await sendWebhook(message(), { allowPrivate: true })).toBe(302)
  })
  it('gives up on an address that never answers', async () => {
    answer = 0
    await expect(sendWebhook(message(), { allowPrivate: true, timeoutMs: 100 })).rejects.toThrow('No answer in time')
  })
})

describe('deliverDue', () => {
  const row = (n: number) => ({
    delivery_id: `d${n}`, attempt: 2, target_url: `https://example.com/${n}`, secret: 's', form_id: 'f', form_name: 'Contact',
    submission_id: `s${n}`, submitted_at: '2026-12-26T00:00:00Z', data: { a: n }, files: [],
  })
  const fakeDb = (batches: unknown[][]) => {
    const finished: Record<string, unknown>[] = []
    const rpc = async (name: string, args: Record<string, unknown>) => {
      if (name === 'claim_webhook_deliveries') return { data: batches.shift() ?? [], error: null }
      finished.push(args)
      return { error: null }
    }
    return { db: { rpc } as unknown as SupabaseClient, finished }
  }
  it('records success, bad answers and errors separately', async () => {
    const { db, finished } = fakeDb([[row(1), row(2), row(3)]])
    const send = vi.fn(async ({ url }: { url: string }) => {
      if (url.endsWith('3')) throw new Error('refused')
      return url.endsWith('2') ? 500 : 204
    })
    expect(await deliverDue(db, send)).toBe(3)
    expect(send.mock.calls[0][0]).toMatchObject({
      deliveryId: 'd1',
      payload: { event: 'submission.created', form: { id: 'f', name: 'Contact' }, submission: { id: 's1', data: { a: 1 }, files: [] } },
    })
    expect(finished).toEqual([
      { p_delivery_id: 'd1', p_attempt: 2, p_status_code: 204, p_error: null },
      { p_delivery_id: 'd2', p_attempt: 2, p_status_code: 500, p_error: 'The address answered 500' },
      { p_delivery_id: 'd3', p_attempt: 2, p_status_code: null, p_error: 'refused' },
    ])
  })
  it('keeps going while full batches come back', async () => {
    const { db } = fakeDb([Array.from({ length: 20 }, (_, i) => row(i)), [row(99)]])
    expect(await deliverDue(db, async () => 200)).toBe(21)
  })
  it('stops quietly when the database refuses', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = { rpc: async () => ({ data: null, error: { code: 'X', message: 'no' } }) } as unknown as SupabaseClient
    expect(await deliverDue(db)).toBe(0)
    log.mockRestore()
  })
})
