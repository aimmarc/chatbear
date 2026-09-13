import type { SyncItemKind } from './types'

/**
 * `Session` has no `updatedAt` field, but `Message` carries `updatedAt` and
 * `timestamp`. Deriving the session stamp from its newest message is what makes
 * first-time sync work: without it every pre-existing session would fall back to
 * `Date.now()` on both devices and produce a wall of bogus conflicts.
 */
export function deriveSessionUpdatedAt(session: unknown, fallback: number): number {
  if (!session || typeof session !== 'object') return fallback
  const messages = (session as { messages?: unknown }).messages
  if (!Array.isArray(messages) || messages.length === 0) return fallback

  let latest = 0
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue
    const candidate = message as { updatedAt?: unknown; timestamp?: unknown; createdAt?: unknown }
    const value = firstNumber(candidate.updatedAt, candidate.timestamp, candidate.createdAt)
    if (value !== null && value > latest) latest = value
  }
  return latest > 0 ? latest : fallback
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return null
}

/** Timestamp to record for an item, derived from its content when possible. */
export function deriveUpdatedAt(kind: SyncItemKind, value: unknown, fallback: number): number {
  if (kind === 'session') return deriveSessionUpdatedAt(value, fallback)
  return fallback
}
