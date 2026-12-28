import { EventEmitter } from 'events'
import { checkTls, formatTlsResult, PQ_GROUPS, resolveTlsTarget, TlsConnect } from './checkTls'

type Behaviour =
  | { ok: true; protocol: string; group: string }
  | { error: string; code?: string }
  | { timeout: true }
  | { throws: string }

/** A fake tls.connect: the behaviour depends on the ecdhCurve offered (or 'default'). */
const fakeConnect = (
  byGroup: Record<string, Behaviour>
): { connect: TlsConnect; calls: string[] } => {
  const calls: string[] = []
  const connect = ((opts: { ecdhCurve?: string }) => {
    const key = opts.ecdhCurve || 'default'
    calls.push(key)
    const b = byGroup[key] ?? byGroup['*']
    if (b && 'throws' in b) throw new Error(b.throws)
    const socket = new EventEmitter() as EventEmitter & Record<string, unknown>
    socket.destroy = jest.fn()
    socket.getProtocol = () => (b && 'ok' in b ? b.protocol : null)
    socket.getEphemeralKeyInfo = () => (b && 'ok' in b ? { name: b.group } : null)
    setImmediate(() => {
      if (!b)
        socket.emit('error', Object.assign(new Error('handshake failure'), { code: 'ERR_SSL' }))
      else if ('ok' in b) socket.emit('secureConnect')
      else if ('timeout' in b) socket.emit('timeout')
      else socket.emit('error', Object.assign(new Error(b.error), { code: b.code }))
    })
    return socket
  }) as unknown as TlsConnect
  return { connect, calls }
}

const target = { host: 'api.example.com', port: 443 }

describe('resolveTlsTarget', () => {
  it('prefers the --baseUrl override', () => {
    expect(
      resolveTlsTarget('https://api.override.com/v1', {
        servers: [{ url: 'https://x.com' }]
      })
    ).toEqual({
      host: 'api.override.com',
      port: 443
    })
  })

  it('uses the first server with variable defaults', () => {
    const oas = {
      servers: [
        {
          url: 'https://{region}.example.com:8443/v2',
          variables: { region: { default: 'eu' } }
        }
      ]
    }
    expect(resolveTlsTarget(undefined, oas)).toEqual({
      host: 'eu.example.com',
      port: 8443
    })
  })

  it('skips http, Postman variables, unresolved variables and missing servers', () => {
    expect(resolveTlsTarget('http://api.example.com')).toHaveProperty('skipped')
    expect(resolveTlsTarget('{{baseUrl}}')).toHaveProperty('skipped')
    expect(
      resolveTlsTarget(undefined, {
        servers: [{ url: 'https://{tenant}.example.com' }]
      })
    ).toHaveProperty('skipped')
    expect(resolveTlsTarget(undefined, {})).toHaveProperty('skipped')
  })

  it('gives the Postman reason for {{baseUrl}}', () => {
    expect(resolveTlsTarget('{{baseUrl}}')).toEqual({
      skipped: 'the base URL is a Postman variable ({{baseUrl}})'
    })
  })

  it('handles long runs of opening braces and detects nonempty placeholders', () => {
    const url = 'https://api.example.com/' + '{'.repeat(20000)
    expect(resolveTlsTarget(url)).toEqual(target)
    expect(resolveTlsTarget('https://api.example.com/{}{}' + '{name}')).toHaveProperty('skipped')
    expect(resolveTlsTarget('https://api.example.com/{{}')).toHaveProperty('skipped')
    expect(resolveTlsTarget('https://api.example.com/{}{}')).toEqual(target)
  })

  it('skips a relative server URL instead of guessing a host', () => {
    const r = resolveTlsTarget(undefined, { servers: [{ url: '/api/v3' }] })
    expect(r).toHaveProperty('skipped')
    expect((r as { skipped: string }).skipped).toContain('--baseUrl')
  })

  it('removes the brackets of an IPv6 literal', () => {
    expect(resolveTlsTarget('https://[::1]:8443')).toEqual({
      host: '::1',
      port: 8443
    })
  })
})

describe('checkTls', () => {
  it('reports ready when the first post-quantum group is accepted', async () => {
    const { connect, calls } = fakeConnect({
      X25519MLKEM768: {
        ok: true,
        protocol: 'TLSv1.3',
        group: 'X25519MLKEM768'
      }
    })
    const r = await checkTls(target, { connect })
    expect(r).toMatchObject({
      status: 'ready',
      protocol: 'TLSv1.3',
      group: 'X25519MLKEM768'
    })
    expect(calls).toEqual(['X25519MLKEM768'])
  })

  it('tries the other post-quantum groups', async () => {
    const { connect, calls } = fakeConnect({
      SecP384r1MLKEM1024: {
        ok: true,
        protocol: 'TLSv1.3',
        group: 'SecP384r1MLKEM1024'
      }
    })
    const r = await checkTls(target, { connect })
    expect(r.status).toBe('ready')
    expect(calls).toEqual(PQ_GROUPS)
  })

  it('reports classical key exchange on TLS 1.3', async () => {
    const { connect, calls } = fakeConnect({
      default: { ok: true, protocol: 'TLSv1.3', group: 'X25519' }
    })
    const r = await checkTls(target, { connect })
    expect(r).toMatchObject({ status: 'classical', group: 'X25519' })
    expect(calls).toEqual([...PQ_GROUPS, 'default'])
    expect(formatTlsResult(r)).toContain('not ready')
  })

  it('reports TLS 1.2', async () => {
    const { connect } = fakeConnect({
      default: { ok: true, protocol: 'TLSv1.2', group: 'prime256v1' }
    })
    const r = await checkTls(target, { connect })
    expect(r.status).toBe('tls12')
    expect(formatTlsResult(r)).toContain('needs TLS 1.3')
  })

  it('prints no empty group for TLS 1.2 with RSA key exchange', () => {
    const out = formatTlsResult({
      status: 'tls12',
      host: 'api.example.com',
      port: 443,
      protocol: 'TLSv1.2',
      group: null
    })
    expect(out).not.toContain('null')
    expect(out).toBe(
      'not ready (api.example.com): TLSv1.2. Post-quantum key exchange needs TLS 1.3'
    )
  })

  it('sends no SNI for an IP address', async () => {
    const seen: Array<{ servername?: string }> = []
    const { connect } = fakeConnect({
      '*': { ok: true, protocol: 'TLSv1.3', group: 'X25519MLKEM768' }
    })
    const spy = ((opts: { servername?: string }) => {
      seen.push(opts)
      return (connect as unknown as (o: unknown) => unknown)(opts)
    }) as unknown as TlsConnect
    await checkTls({ host: '::1', port: 8443 }, { connect: spy })
    expect(seen[0].servername).toBeUndefined()
    await checkTls(target, { connect: spy })
    expect(seen[seen.length - 1].servername).toBe('api.example.com')
  })

  it('reports unknown, not "not ready", on a timeout', async () => {
    const { connect } = fakeConnect({ '*': { timeout: true } })
    const r = await checkTls(target, { connect })
    expect(r.status).toBe('unknown')
    expect(r.reason).toContain('did not answer')
  })

  it('reports unknown when the local OpenSSL does not support ML-KEM', async () => {
    const { connect } = fakeConnect({
      X25519MLKEM768: { throws: 'Failed to set ECDH curve' },
      SecP256r1MLKEM768: { throws: 'Failed to set ECDH curve' },
      SecP384r1MLKEM1024: { throws: 'Failed to set ECDH curve' }
    })
    const r = await checkTls(target, { connect })
    expect(r.status).toBe('unknown')
    expect(r.reason).toContain('does not support ML-KEM')
  })
})
