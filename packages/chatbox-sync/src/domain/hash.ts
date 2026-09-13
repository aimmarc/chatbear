/**
 * Deterministic serialisation + hashing.
 *
 * Key order must not affect the hash, otherwise two devices holding logically
 * identical data would report a false conflict on every sync.
 */
export function stableStringify(value: unknown): string {
  return serialize(value)
}

function serialize(value: unknown): string {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${serialize(item)}`).join(',')}}`
}

/** FNV-1a (32-bit). Deterministic across Node, browsers and Electron. */
export function hashString(input: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function hashValue(value: unknown): string {
  return hashString(stableStringify(value))
}
