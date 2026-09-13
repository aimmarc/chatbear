import { decodeItem, encodeItem, isTombstone } from '../domain/codec'
import { resolveConflict } from '../domain/conflict'
import { diffManifests } from '../domain/diff'
import { stableStringify } from '../domain/hash'
import { mergeMessages } from '../domain/merge'
import { conflictKeyFor, resolvePolicy, syncableKeys } from '../domain/policy'
import { deriveUpdatedAt } from '../domain/timestamp'
import { createEmptyManifest, sanitizeManifest, SYNC_MANIFEST_FILE } from '../domain/types'
import type { SyncItemKind, SyncManifest } from '../domain/types'
import type { SyncClockPort } from '../ports/clock'
import { systemClock } from '../ports/clock'
import type { SyncLoggerPort } from '../ports/logger'
import { noopLogger } from '../ports/logger'
import type { RemoteStorePort } from '../ports/remote-store'
import type { SyncStoragePort } from '../ports/storage'
import type { DirtyEntry } from './dirty-tracker'

/** Device-local bookkeeping. Covered by the default-deny policy, never uploaded. */
export const SYNC_MANIFEST_STORAGE_KEY = 'sync:manifest'

export interface SyncServiceOptions {
  storage: SyncStoragePort
  remote: RemoteStorePort
  deviceId: string
  clock?: SyncClockPort
  logger?: SyncLoggerPort
}

export interface SyncResult {
  downloaded: number
  uploaded: number
  conflicts: number
  conflictKeys: string[]
  updatedAt: number
}

type Identifiable = { id: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asIdentifiables(value: unknown): Identifiable[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Identifiable => isRecord(item) && typeof item.id === 'string')
}

function messageTime(message: Identifiable): number {
  const candidate = message as { updatedAt?: unknown; timestamp?: unknown; createdAt?: unknown }
  for (const value of [candidate.updatedAt, candidate.timestamp, candidate.createdAt]) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

function metaFrom(encoded: {
  id: string
  kind: SyncItemKind
  file: string
  hash: string
  updatedAt: number
  deleted: boolean
}) {
  return {
    id: encoded.id,
    kind: encoded.kind,
    file: encoded.file,
    hash: encoded.hash,
    updatedAt: encoded.updatedAt,
    deleted: encoded.deleted,
  }
}

/**
 * Platform-agnostic sync orchestration.
 *
 * Everything this class touches sits behind a port, so the same code runs in the
 * renderer, in plain Node tests, and later on web and mobile.
 */
export class SyncService {
  private readonly storage: SyncStoragePort
  private readonly remote: RemoteStorePort
  private readonly deviceId: string
  private readonly clock: SyncClockPort
  private readonly logger: SyncLoggerPort

  constructor(options: SyncServiceOptions) {
    this.storage = options.storage
    this.remote = options.remote
    this.deviceId = options.deviceId
    this.clock = options.clock ?? systemClock
    this.logger = options.logger ?? noopLogger
  }

  async syncNow(dirty: DirtyEntry[] = []): Promise<SyncResult> {
    const local = await this.loadLocalManifest(dirty)
    const remote = (await this.remote.getManifest()) ?? createEmptyManifest('remote', 0)
    const plan = diffManifests(local, remote)

    const toDownload = [...plan.toDownload]
    const toUpload = [...plan.toUpload]
    const localWinsConflicts = new Set<string>()

    for (const conflict of plan.conflicts) {
      if (resolveConflict(conflict) === 'local') {
        localWinsConflicts.add(conflict.id)
        toUpload.push(conflict.id)
      } else {
        toDownload.push(conflict.id)
      }
    }

    const uploadIds = [...new Set(toUpload)]
    const conflicted = new Set(plan.conflicts.map((conflict) => conflict.id))
    const conflictKeys: string[] = []

    // Timestamps are read before `local.items` is mutated, so a merged result
    // can still be stamped relative to the versions it came from.
    const originalUpdatedAt = new Map<string, number>()
    for (const [id, item] of Object.entries(local.items)) originalUpdatedAt.set(id, item.updatedAt)

    // Remote bytes are needed not only to overwrite local state, but also to
    // merge into the winning side of a conflict. Uploading the raw local value
    // in that case would drop the other device's messages for good.
    const fetchIds = [...new Set([...toDownload, ...localWinsConflicts])]
    const contents = await this.fetch(remote, local, fetchIds)

    // A merge produces content that neither side has, so it has to be pushed
    // back up, otherwise the two devices would never converge.
    const mergedIds = new Set<string>()
    let downloaded = 0

    for (const id of toDownload) {
      const meta = remote.items[id] ?? local.items[id]
      if (!meta) continue

      const incoming = this.decode(contents[meta.file], id, meta.file)
      if (incoming === undefined) continue

      if (isTombstone(incoming)) {
        if ((await this.storage.get(id)) !== null) await this.storage.remove(id)
        delete local.items[id]
        downloaded += 1
        continue
      }

      if (conflicted.has(id)) {
        const current = await this.storage.get(id)
        if (current !== null) {
          const backupKey = conflictKeyFor(id, this.clock.now())
          await this.storage.set(backupKey, current)
          conflictKeys.push(backupKey)
        }
      }

      const merged = await this.mergeInto(id, incoming)
      if (stableStringify(merged) !== stableStringify(incoming)) mergedIds.add(id)

      await this.storage.set(id, merged)
      local.items[id] = { ...meta }
      downloaded += 1
    }

    for (const id of localWinsConflicts) {
      const meta = remote.items[id]
      if (!meta) continue
      const incoming = this.decode(contents[meta.file], id, meta.file)
      if (incoming === undefined || isTombstone(incoming)) continue

      const merged = await this.mergeInto(id, incoming)
      if (stableStringify(merged) !== stableStringify(incoming)) mergedIds.add(id)
      await this.storage.set(id, merged)
    }

    const pendingUpload = [...new Set([...uploadIds, ...mergedIds])]
    const files: Record<string, string | null> = {}
    let uploaded = 0

    for (const id of pendingUpload) {
      const policy = resolvePolicy(id)
      if (!policy.sync) continue

      const value = await this.storage.get(id)
      if (value === null && !local.items[id]) continue

      const dirtyEntry = dirty.find((entry) => entry.id === id)
      // A merged or conflict-winning result is newer than both of its inputs, so
      // it gets a strictly later stamp. Without this the devices would keep
      // rediscovering the same conflict on every pass.
      const needsBump = mergedIds.has(id) || localWinsConflicts.has(id)
      const base = needsBump
        ? Math.max(
            dirtyEntry?.updatedAt ?? 0,
            remote.items[id]?.updatedAt ?? 0,
            originalUpdatedAt.get(id) ?? 0,
            this.clock.now()
          )
        : (dirtyEntry?.updatedAt ?? deriveUpdatedAt(policy.kind, value, this.clock.now()))

      const encoded = encodeItem({ id, value, updatedAt: base, deleted: value === null })
      if (!encoded) continue

      files[encoded.file] = encoded.content
      local.items[id] = metaFrom(encoded)
      uploaded += 1
    }

    if (downloaded > 0 || uploaded > 0) {
      local.updatedAt = this.clock.now()
      files[SYNC_MANIFEST_FILE] = JSON.stringify(local)
      const result = await this.remote.putItems(files)
      local.updatedAt = result.updatedAt
      await this.storage.set(SYNC_MANIFEST_STORAGE_KEY, local)
    }

    return {
      downloaded,
      uploaded,
      conflicts: plan.conflicts.length,
      conflictKeys,
      updatedAt: local.updatedAt,
    }
  }

  private async fetch(
    remote: SyncManifest,
    local: SyncManifest,
    ids: string[]
  ): Promise<Record<string, string | null>> {
    const files = ids
      .map((id) => remote.items[id]?.file ?? local.items[id]?.file)
      .filter((file): file is string => typeof file === 'string')
    if (files.length === 0) return {}
    return this.remote.getItems([...new Set(files)])
  }

  private decode(raw: string | null | undefined, id: string, file: string): unknown | undefined {
    if (raw === null || raw === undefined) return undefined
    const parsed = decodeItem<unknown>(raw)
    if (parsed === null) {
      this.logger.log('warn', 'skipping unparsable remote item', { id, file })
    }
    return parsed ?? undefined
  }

  private async loadLocalManifest(dirty: DirtyEntry[]): Promise<SyncManifest> {
    const stored = sanitizeManifest(await this.storage.get<unknown>(SYNC_MANIFEST_STORAGE_KEY))
    const manifest = stored ?? this.emptyManifest()
    manifest.deviceId = this.deviceId

    if (!stored) await this.snapshotAll(manifest)

    for (const entry of dirty) {
      const policy = resolvePolicy(entry.id)
      if (!policy.sync) continue
      const value = entry.deleted ? null : await this.storage.get(entry.id)
      const encoded = encodeItem({ id: entry.id, value, updatedAt: entry.updatedAt, deleted: entry.deleted })
      if (encoded) manifest.items[entry.id] = metaFrom(encoded)
    }

    return manifest
  }

  private emptyManifest(): SyncManifest {
    return createEmptyManifest(this.deviceId, this.clock.now())
  }

  /** First run: no manifest yet, so snapshot every syncable key. */
  private async snapshotAll(manifest: SyncManifest): Promise<void> {
    for (const key of syncableKeys(await this.storage.keys())) {
      const policy = resolvePolicy(key)
      if (!policy.sync) continue
      const value = await this.storage.get(key)
      if (value === null) continue
      const encoded = encodeItem({
        id: key,
        value,
        updatedAt: deriveUpdatedAt(policy.kind, value, this.clock.now()),
      })
      if (encoded) manifest.items[key] = metaFrom(encoded)
    }
  }

  /**
   * Non-message fields follow the last-writer-wins winner; messages are unioned
   * by id so an offline session on either device is never discarded.
   */
  private async mergeInto(id: string, incoming: unknown): Promise<unknown> {
    const policy = resolvePolicy(id)
    if (!policy.sync || policy.kind !== 'session') return incoming

    const current = await this.storage.get(id)
    if (!isRecord(current) || !isRecord(incoming)) return incoming

    const localMessages = asIdentifiables(current.messages)
    const remoteMessages = asIdentifiables(incoming.messages)
    if (localMessages.length === 0 || remoteMessages.length === 0) return incoming

    return { ...incoming, messages: mergeMessages(localMessages, remoteMessages, messageTime) }
  }
}
