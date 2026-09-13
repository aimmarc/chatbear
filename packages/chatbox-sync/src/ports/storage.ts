/**
 * Local key/value access required by the sync engine.
 *
 * Structurally identical to `KeyValueStoragePort` from `@chatbox/core`, so any
 * host adapter built for core can be passed straight in. Declared locally to
 * keep this package a dependency-free leaf.
 */
export interface SyncStoragePort {
  get<T = unknown>(key: string): Promise<T | null>
  set<T = unknown>(key: string, value: T): Promise<void>
  remove(key: string): Promise<void>
  keys(): Promise<string[]>
}
