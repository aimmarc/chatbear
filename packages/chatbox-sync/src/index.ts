export { DirtyTracker } from './application/dirty-tracker'
export type { DirtyEntry, DirtyTrackerOptions } from './application/dirty-tracker'
export { SYNC_MANIFEST_STORAGE_KEY, SyncService } from './application/sync-service'
export type { SyncResult, SyncServiceOptions } from './application/sync-service'
export { decodeItem, encodeItem, isTombstone } from './domain/codec'
export type { EncodedItem, EncodeItemArgs } from './domain/codec'
export { resolveConflict } from './domain/conflict'
export type { ConflictWinner, SyncConflict } from './domain/conflict'
export { diffManifests } from './domain/diff'
export type { SyncPlan } from './domain/diff'
export { hashString, hashValue, stableStringify } from './domain/hash'
export { keepLocal, mergeById, mergeMessages, newerBy } from './domain/merge'
export type { Identifiable } from './domain/merge'
export {
  CONFLICT_KEY_PREFIX,
  conflictKeyFor,
  fileForItem,
  redactValue,
  resolvePolicy,
  syncableKeys,
} from './domain/policy'
export type { KeyPolicy, StripPath } from './domain/policy'
export { deriveSessionUpdatedAt, deriveUpdatedAt } from './domain/timestamp'
export {
  createEmptyManifest,
  isManifest,
  isValidMeta,
  sanitizeManifest,
  SYNC_MANIFEST_FILE,
  SYNC_MANIFEST_VERSION,
} from './domain/types'
export type { SyncItemKind, SyncItemMeta, SyncManifest } from './domain/types'
export { createFixedClock, systemClock } from './ports/clock'
export type { SyncClockPort } from './ports/clock'
export { createConsoleLogger, noopLogger } from './ports/logger'
export type { SyncLoggerPort, SyncLogLevel } from './ports/logger'
export type { RemotePutResult, RemoteStorePort } from './ports/remote-store'
export type { SyncStoragePort } from './ports/storage'
