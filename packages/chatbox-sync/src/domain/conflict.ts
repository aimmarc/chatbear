import type { SyncItemKind } from './types'

export interface SyncConflict {
  id: string
  kind: SyncItemKind
  localUpdatedAt: number
  remoteUpdatedAt: number
  localHash: string
  remoteHash: string
}

export type ConflictWinner = 'local' | 'remote'

/**
 * Last-writer-wins, with a tie-break that every device can reproduce.
 *
 * When timestamps match exactly the choice is made by comparing hashes rather
 * than by device identity, so two devices never resolve the same conflict in
 * opposite directions. The losing side is preserved by the caller as a
 * `session:<id>__conflict_<ts>` copy instead of being discarded.
 */
export function resolveConflict(conflict: SyncConflict): ConflictWinner {
  if (conflict.localUpdatedAt !== conflict.remoteUpdatedAt) {
    return conflict.localUpdatedAt > conflict.remoteUpdatedAt ? 'local' : 'remote'
  }
  return conflict.localHash >= conflict.remoteHash ? 'local' : 'remote'
}
