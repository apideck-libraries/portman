const networkErrors: Record<string, string> = {
  ENOTFOUND: 'DNS lookup failed',
  EAI_AGAIN: 'DNS lookup temporarily failed',
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection reset',
  ETIMEDOUT: 'Connection timed out',
  EHOSTUNREACH: 'Host unreachable',
  ENETUNREACH: 'Network unreachable',
  CERT_HAS_EXPIRED: 'TLS certificate expired',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'TLS certificate verification failed',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'TLS certificate is self-signed'
}

// Network errors often wrap the useful code in cause. Report known codes only,
// since arbitrary error messages can contain URLs, credentials or headers.
export function describeNetworkFailure(error: unknown): string {
  const seen = new Set<object>()
  let current = error
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current)
    const detail = current as { code?: unknown; cause?: unknown }
    if (
      typeof detail.code === 'string' &&
      Object.prototype.hasOwnProperty.call(networkErrors, detail.code)
    )
      return 'HTTP request failed: ' + networkErrors[detail.code] + ' (' + detail.code + ')'
    current = detail.cause
  }
  return 'HTTP request failed'
}

export function describeExecutionFailure(error: unknown): string {
  const detail = describeNetworkFailure(error)
  return detail === 'HTTP request failed'
    ? 'Native request execution failed'
    : 'Native request execution failed: ' + detail
}
