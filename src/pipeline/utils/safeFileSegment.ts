import { createHash } from 'crypto'

// Leave room for extensions and collision suffixes on common filesystems.
export function safeFileSegment(name: string): string {
  let segment =
    name
      // oxlint-disable-next-line eslint/no-control-regex
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/^\.+/, '_')
      .replace(/[. ]+$/, '') || 'request'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)) segment = '_' + segment
  if (Buffer.byteLength(segment, 'utf8') <= 180) return segment
  const hash = createHash('sha256').update(name).digest('hex').slice(0, 10)
  let prefix = ''
  for (const char of segment) {
    if (Buffer.byteLength(prefix + char, 'utf8') > 169) break
    prefix += char
  }
  return prefix + '_' + hash
}
