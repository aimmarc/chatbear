import type { SyncItemKind } from './types'

/**
 * Path into a settings object that must be stripped before upload.
 * `*` matches every value of an array or object at that level.
 * Example: ['providers', '*', 'apiKey'] removes the apiKey of every provider.
 */
export type StripPath = readonly string[]

/**
 * Losers of a conflict are kept locally for the user to review. They must never
 * sync, otherwise every device would re-upload its own copy forever.
 */
export const CONFLICT_KEY_PREFIX = '__conflict:'

/** Device-local sync bookkeeping, also never uploaded. */
export const SYNC_STATE_KEY_PREFIX = 'sync:'

export function conflictKeyFor(id: string, timestamp: number): string {
  return `${CONFLICT_KEY_PREFIX}${id}:${timestamp}`
}

export type KeyPolicy = { sync: false } | { sync: true; kind: SyncItemKind; strip?: StripPath[] }

/**
 * Default-deny: a key is only synced when explicitly listed here.
 * Adding a new storage key therefore cannot silently leak data.
 */
const EXACT_RULES: Record<string, KeyPolicy> = {
  'chat-sessions-list': { sync: true, kind: 'sessionList' },
  settings: {
    sync: true,
    kind: 'settings',
    strip: [['licenseKey'], ['licenseDetail'], ['licenseInstances'], ['providers', '*', 'apiKey']],
  },
  myCopilots: { sync: true, kind: 'copilots' },

  // Credentials and device-local state never leave the machine.
  authInfo: { sync: false },
  configs: { sync: false },
  configVersion: { sync: false },
  remoteConfig: { sync: false },
  // Legacy monolithic blob, superseded by per-session `session:<id>` items.
  'chat-sessions': { sync: false },
}

const PREFIX_RULES: ReadonlyArray<{ prefix: string; policy: KeyPolicy }> = [
  { prefix: 'session:', policy: { sync: true, kind: 'session' } },
  // Attachments live in the separate blob channel and are out of scope.
  { prefix: 'picture:', policy: { sync: false } },
  { prefix: 'file:', policy: { sync: false } },
  { prefix: 'link:', policy: { sync: false } },
  // Losers of a conflict are kept locally for the user to review. They must
  // never sync, otherwise every device would re-upload its own copy forever.
  { prefix: CONFLICT_KEY_PREFIX, policy: { sync: false } },
  // Sync bookkeeping is device-local.
  { prefix: SYNC_STATE_KEY_PREFIX, policy: { sync: false } },
]

const DENY: KeyPolicy = { sync: false }

export function resolvePolicy(key: string): KeyPolicy {
  const exact = EXACT_RULES[key]
  if (exact) return exact
  for (const rule of PREFIX_RULES) {
    if (key.startsWith(rule.prefix)) return rule.policy
  }
  return DENY
}

/** Storage keys eligible for sync, resolved from the live key list. */
export function syncableKeys(keys: readonly string[]): string[] {
  return keys.filter((key) => resolvePolicy(key).sync)
}

/**
 * Returns a copy of `value` with every stripped path removed.
 * `value` must be JSON-serialisable, which is already a requirement for upload.
 */
export function redactValue<T>(value: T, paths: readonly StripPath[]): T {
  if (paths.length === 0) return value
  const clone = JSON.parse(JSON.stringify(value ?? null)) as T
  for (const path of paths) applyStrip(clone, path)
  return clone
}

function applyStrip(node: unknown, path: readonly string[]): void {
  if (node === null || typeof node !== 'object' || path.length === 0) return
  const [head, ...rest] = path

  if (head === '*') {
    const container = node as Record<string, unknown> | unknown[]
    const values = Array.isArray(container) ? container : Object.values(container as Record<string, unknown>)
    for (const value of values) {
      if (rest.length > 0) applyStrip(value, rest)
    }
    return
  }

  const record = node as Record<string, unknown>
  if (!(head in record)) return
  if (rest.length === 0) {
    delete record[head]
    return
  }
  applyStrip(record[head], rest)
}

/** Gist filename for a given item id. Gist renders `/` as folder grouping. */
export function fileForItem(id: string, kind: SyncItemKind): string {
  if (kind === 'session') {
    const sessionId = id.startsWith('session:') ? id.slice('session:'.length) : id
    return `sessions/${sessionId}.json`
  }
  if (kind === 'sessionList') return 'sessions/index.json'
  if (kind === 'settings') return 'settings.json'
  return 'copilots.json'
}
