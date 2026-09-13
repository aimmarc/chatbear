import { hashValue } from './hash'
import { fileForItem, redactValue, resolvePolicy } from './policy'
import type { SyncItemKind } from './types'

export interface EncodedItem {
  id: string
  kind: SyncItemKind
  file: string
  content: string
  hash: string
  updatedAt: number
  deleted: boolean
}

export interface EncodeItemArgs {
  id: string
  value: unknown
  updatedAt: number
  deleted?: boolean
}

/**
 * Serialises one storage entry for upload.
 *
 * Redaction is applied here rather than at the call site so a caller cannot
 * accidentally upload a value that still holds credentials.
 * Returns `null` when the key is not syncable under the current policy.
 */
export function encodeItem(args: EncodeItemArgs): EncodedItem | null {
  const policy = resolvePolicy(args.id)
  if (!policy.sync) return null

  const deleted = args.deleted === true
  const payload = deleted ? { __deleted: true, id: args.id } : redactValue(args.value, policy.strip ?? [])
  const content = JSON.stringify(payload)

  return {
    id: args.id,
    kind: policy.kind,
    file: fileForItem(args.id, policy.kind),
    content,
    hash: hashValue(payload),
    updatedAt: args.updatedAt,
    deleted,
  }
}

/** Parses a remote payload. Returns `null` on malformed input. */
export function decodeItem<T = unknown>(content: string): T | null {
  try {
    return JSON.parse(content) as T
  } catch {
    return null
  }
}

export function isTombstone(value: unknown): boolean {
  return !!value && typeof value === 'object' && (value as { __deleted?: boolean }).__deleted === true
}
