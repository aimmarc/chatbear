import { resolvePolicy } from '../domain/policy'
import type { SyncClockPort } from '../ports/clock'
import { systemClock } from '../ports/clock'

export interface DirtyEntry {
  id: string
  updatedAt: number
  deleted: boolean
}

export interface DirtyTrackerOptions {
  clock?: SyncClockPort
}

/**
 * Records which syncable keys changed since the last sync.
 *
 * The host calls `mark` from `BaseStorage.setItem` and `markDeleted` from
 * `removeItem`. Only `setItem` should be instrumented: `BaseStorage.getItem`
 * writes a default value through `setItemNow`, so instrumenting that path would
 * mark every key dirty the first time it is merely read.
 */
export class DirtyTracker {
  private readonly clock: SyncClockPort
  private readonly entries = new Map<string, DirtyEntry>()

  constructor(options: DirtyTrackerOptions = {}) {
    this.clock = options.clock ?? systemClock
  }

  mark(key: string): void {
    if (!resolvePolicy(key).sync) return
    this.entries.set(key, { id: key, updatedAt: this.clock.now(), deleted: false })
  }

  markDeleted(key: string): void {
    if (!resolvePolicy(key).sync) return
    this.entries.set(key, { id: key, updatedAt: this.clock.now(), deleted: true })
  }

  isDirty(key: string): boolean {
    return this.entries.has(key)
  }

  get size(): number {
    return this.entries.size
  }

  /** Returns everything pending and resets the tracker. */
  take(): DirtyEntry[] {
    const entries = [...this.entries.values()]
    this.entries.clear()
    return entries
  }

  peek(): DirtyEntry[] {
    return [...this.entries.values()]
  }

  clear(): void {
    this.entries.clear()
  }
}
