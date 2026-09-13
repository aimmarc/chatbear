import type { SyncConflict } from './conflict'
import type { SyncItemMeta, SyncManifest } from './types'

export interface SyncPlan {
  toDownload: string[]
  toUpload: string[]
  conflicts: SyncConflict[]
}

/**
 * Three-way comparison of the local and remote manifests.
 *
 * Identical hashes short-circuit before any timestamp comparison, so two
 * devices that hold the same content never fight over ordering noise.
 * Deletions are compared with the same last-writer-wins rule as edits, which is
 * why tombstones are kept in the manifest instead of removing Gist files.
 */
export function diffManifests(local: SyncManifest, remote: SyncManifest): SyncPlan {
  const toDownload: string[] = []
  const toUpload: string[] = []
  const conflicts: SyncConflict[] = []

  const ids = new Set<string>([...Object.keys(local.items), ...Object.keys(remote.items)])

  for (const id of ids) {
    const localMeta: SyncItemMeta | undefined = local.items[id]
    const remoteMeta: SyncItemMeta | undefined = remote.items[id]

    if (!localMeta && !remoteMeta) continue

    if (!localMeta && remoteMeta) {
      if (!remoteMeta.deleted) toDownload.push(id)
      continue
    }

    if (localMeta && !remoteMeta) {
      if (!localMeta.deleted) toUpload.push(id)
      continue
    }

    const l = localMeta as SyncItemMeta
    const r = remoteMeta as SyncItemMeta

    if (l.hash === r.hash) continue
    if (l.deleted && r.deleted) continue

    if (l.updatedAt > r.updatedAt) {
      toUpload.push(id)
      continue
    }
    if (r.updatedAt > l.updatedAt) {
      toDownload.push(id)
      continue
    }

    conflicts.push({
      id,
      kind: l.kind,
      localUpdatedAt: l.updatedAt,
      remoteUpdatedAt: r.updatedAt,
      localHash: l.hash,
      remoteHash: r.hash,
    })
  }

  return { toDownload, toUpload, conflicts }
}
