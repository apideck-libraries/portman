import net from 'net'
import tls from 'tls'

/** Hybrid post-quantum key exchange groups (TLS 1.3), tried one at a time. */
export const PQ_GROUPS = ['X25519MLKEM768', 'SecP256r1MLKEM768', 'SecP384r1MLKEM1024']

export type TlsCheckStatus = 'ready' | 'classical' | 'tls12' | 'unknown' | 'skipped'

export interface TlsCheckResult {
  status: TlsCheckStatus
  host?: string
  port?: number
  protocol?: string | null
  group?: string | null
  reason?: string
}

export interface TlsTarget {
  host: string
  port: number
}

type HandshakeResult =
  | { ok: true; protocol: string | null; group: string | null }
  | { ok: false; timeout?: boolean; unsupported?: boolean; error?: string }

export type TlsConnect = typeof tls.connect

// Match the existing nonempty brace check without repeatedly scanning the
// remainder of the URL for each opening brace.
function hasUnresolvedVariable(url: string): boolean {
  let start = url.indexOf('{')
  while (start !== -1) {
    const end = url.indexOf('}', start + 1)
    if (end === -1) return false
    if (end > start + 1) return true
    start = url.indexOf('{', end + 1)
  }
  return false
}

/**
 * Resolve the host to test: the --baseUrl override first, else the first server of the
 * OpenAPI document, with server variables replaced by their default values.
 */
export const resolveTlsTarget = (
  baseUrl: string | undefined,
  oas?: unknown
): TlsTarget | { skipped: string } => {
  let url = baseUrl || ''
  if (!url) {
    const server = (
      oas as
        | { servers?: { url: string; variables?: Record<string, { default?: unknown }> }[] }
        | undefined
    )?.servers?.[0]
    if (!server?.url)
      return {
        skipped: 'no base URL: set --baseUrl or add servers to the spec'
      }
    url = server.url
    for (const [name, variable] of Object.entries(server.variables || {})) {
      url = url.split(`{${name}}`).join(String(variable.default ?? ''))
    }
  }
  if (url.startsWith('{{')) return { skipped: `the base URL is a Postman variable (${url})` }
  if (hasUnresolvedVariable(url))
    return { skipped: `the base URL has unresolved variables (${url})` }
  // OpenAPI allows relative server URLs. They have no host, so do not guess one.
  if (url.startsWith('/')) return { skipped: `the base URL is relative (${url}): set --baseUrl` }

  let parsed: URL
  try {
    parsed = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`)
  } catch {
    return { skipped: `the base URL is not a valid URL (${url})` }
  }
  if (parsed.protocol !== 'https:') return { skipped: `the base URL does not use https (${url})` }
  // URL.hostname keeps the brackets of an IPv6 literal; tls.connect needs the bare address.
  const host = parsed.hostname.replace(/^\[(.*)\]$/, '$1')
  return { host, port: parsed.port ? Number(parsed.port) : 443 }
}

const handshake = (
  connect: TlsConnect,
  target: TlsTarget,
  group: string | null,
  timeoutMs: number
): Promise<HandshakeResult> =>
  new Promise(resolve => {
    let done = false
    const finish = (r: HandshakeResult): void => {
      if (!done) {
        done = true
        resolve(r)
      }
    }
    let socket: tls.TLSSocket
    try {
      socket = connect({
        host: target.host,
        port: target.port,
        // SNI must not be an IP address (RFC 6066, Node DEP0123).
        ...(net.isIP(target.host) ? {} : { servername: target.host }),
        rejectUnauthorized: false,
        timeout: timeoutMs,
        minVersion: group ? 'TLSv1.3' : 'TLSv1.2',
        ...(group ? { ecdhCurve: group } : {})
      })
    } catch (err) {
      // Node throws synchronously when its OpenSSL build does not know the group
      return finish({
        ok: false,
        unsupported: true,
        error: (err as Error).message
      })
    }
    socket.once('secureConnect', () => {
      const info = socket.getEphemeralKeyInfo() as {
        name?: string
        type?: string
      } | null
      finish({
        ok: true,
        protocol: socket.getProtocol(),
        group: info?.name || info?.type || null
      })
      socket.destroy()
    })
    socket.once('timeout', () => {
      socket.destroy()
      finish({ ok: false, timeout: true })
    })
    socket.once('error', (err: NodeJS.ErrnoException) => {
      const unsupported = /ecdh|curve|group/i.test(err.message) && err.code !== 'ECONNRESET'
      finish({
        ok: false,
        unsupported: unsupported && !/handshake failure|alert/i.test(err.message),
        error: err.code || err.message
      })
    })
  })

/**
 * Test one host for post-quantum TLS key exchange. A timeout or an unsupported local
 * OpenSSL build gives "unknown", never "not ready".
 */
export const checkTls = async (
  target: TlsTarget,
  { timeoutMs = 6000, connect = tls.connect }: { timeoutMs?: number; connect?: TlsConnect } = {}
): Promise<TlsCheckResult> => {
  const base = { host: target.host, port: target.port }
  let unsupportedLocally = 0

  for (const group of PQ_GROUPS) {
    const r = await handshake(connect, target, group, timeoutMs)
    if (r.ok)
      return {
        ...base,
        status: 'ready',
        protocol: r.protocol,
        group: r.group || group
      }
    if (r.timeout)
      return {
        ...base,
        status: 'unknown',
        reason: 'the server did not answer in time'
      }
    if (r.unsupported) unsupportedLocally++
  }
  if (unsupportedLocally === PQ_GROUPS.length) {
    return {
      ...base,
      status: 'unknown',
      reason: `this Node build (OpenSSL ${process.versions.openssl}) does not support ML-KEM. Use a Node build with OpenSSL 3.5 or later (Node 22.20+ or 24.5+)`
    }
  }

  const c = await handshake(connect, target, null, timeoutMs)
  if (!c.ok) {
    return {
      ...base,
      status: 'unknown',
      reason: c.timeout
        ? 'the server did not answer in time'
        : `the TLS connection failed (${c.error})`
    }
  }
  return {
    ...base,
    status: c.protocol === 'TLSv1.3' ? 'classical' : 'tls12',
    protocol: c.protocol,
    group: c.group
  }
}

export const formatTlsResult = (r: TlsCheckResult): string => {
  const host = r.host && net.isIPv6(r.host) ? `[${r.host}]` : r.host
  const where = host ? ` (${host}${r.port && r.port !== 443 ? `:${r.port}` : ''})` : ''
  // A TLS 1.2 server with RSA key exchange has no ephemeral group.
  const group = (g?: string | null): string => (g ? ` (${g})` : '')
  switch (r.status) {
    case 'ready':
      return `ready${where}: ${r.protocol}, ${r.group}`
    case 'classical':
      return `not ready${where}: TLS 1.3 with classical key exchange only${group(r.group)}. Turn on X25519MLKEM768`
    case 'tls12':
      return `not ready${where}: ${r.protocol}${group(r.group)}. Post-quantum key exchange needs TLS 1.3`
    case 'skipped':
      return `skipped: ${r.reason}`
    default:
      return `unknown${where}: ${r.reason}`
  }
}
