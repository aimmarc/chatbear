/**
 * Renderer-side coordinator for the cloud sync feature.
 *
 * Owns one `SyncService` for the lifetime of the renderer, brokers access
 * tokens into it (the main process remains the source of truth) and bridges
 * writes from `BaseStorage` to the engine's dirty tracker.
 *
 * Concurrency: at most one sync runs at a time. Re-entrant `triggerSync`
 * calls coalesce into a 5s debounce, and writes that land mid-sync enqueue a
 * follow-up run rather than getting dropped.
 */
import {
  createConsoleLogger,
  DirtyTracker,
  systemClock,
  SyncService,
  type SyncResult,
} from '@chatbox/sync'
import { atom } from 'jotai'

import storage from '@/storage'
import platform from '@/platform'
import {
  DEFAULT_CLOUD_SYNC_SETTINGS,
  loadCloudSyncSettings,
  saveCloudSyncSettings,
  type CloudSyncSettings,
} from '@/storage/CloudSyncSettingsStorage'
import { buildSyncEnginePorts, type IpcRemoteStore, type PlatformSyncStorage } from './sync-adapters'

export type SyncStatus = 'idle' | 'syncing' | 'success' | 'error'

export interface SyncStatusSnapshot {
  status: SyncStatus
  lastSyncAt: number | null
  lastError: string | null
  inFlight: boolean
}

const INITIAL_STATUS: SyncStatusSnapshot = {
  status: 'idle',
  lastSyncAt: null,
  lastError: null,
  inFlight: false,
}

export const cloudSyncSettingsAtom = atom<CloudSyncSettings>(DEFAULT_CLOUD_SYNC_SETTINGS)
export const cloudSyncStatusAtom = atom<SyncStatusSnapshot>(INITIAL_STATUS)

export interface SyncControllerDeps {
  /** Resolves the GitHub access token to use for the next sync. */
  getAccessToken: () => Promise<string | null>
  /** Debounce window for mutation-driven triggers. Default 5s. */
  debounceMs?: number
}

interface EngineBundle {
  service: SyncService
  dirty: DirtyTracker
  storage: PlatformSyncStorage
  remote: IpcRemoteStore
}

export class SyncController {
  private engine: EngineBundle | null = null
  private status: SyncStatusSnapshot = { ...INITIAL_STATUS }
  private listeners = new Set<(snapshot: SyncStatusSnapshot) => void>()
  private settingsListeners = new Set<(settings: CloudSyncSettings) => void>()
  private baseUnsubscribe: (() => void) | null = null
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private readonly debounceMs: number
  private readonly getAccessToken: () => Promise<string | null>
  private currentPromise: Promise<SyncResult | null> | null = null
  private pending = false
  private currentSettings: CloudSyncSettings | null = null
  private settingsEmit: ((next: CloudSyncSettings) => void) | null = null
  private statusEmit: ((next: SyncStatusSnapshot) => void) | null = null

  constructor(deps: SyncControllerDeps) {
    this.getAccessToken = deps.getAccessToken
    this.debounceMs = deps.debounceMs ?? 5_000
  }

  /**
   * Wire up the controller. Call once from an app-root effect. Loads persisted
   * settings, configures atoms, and starts observing the local store.
   */
  async start(): Promise<void> {
    const settings = await loadCloudSyncSettings()
    this.applySettings(settings)
    this.settingsEmit?.(settings)
    this.statusEmit?.(this.status)
    this.bindMutationObserver()
  }

  /** Apply a settings snapshot live. */
  applySettings(settings: CloudSyncSettings): void {
    const previousGist = this.currentSettings?.gistId ?? null
    this.currentSettings = settings
    this.emitSettings(settings)
    if (!settings.enabled || !settings.gistId) {
      this.teardownEngine()
      return
    }
    if (this.engine && this.engine.remote['lastGist'] === settings.gistId) {
      // Same gist? Nothing to rebuild, just persist the new shape.
      void previousGist
      return
    }
    this.rebuildEngine(settings)
  }

  /**
   * Wire atom setters so React renders when controller state changes. Callers
   * pass Jotai setter functions; this class never references React directly.
   */
  bridgeAtoms(
    setters: {
      onSettings?: (next: CloudSyncSettings) => void
      onStatus?: (next: SyncStatusSnapshot) => void
    } = {}
  ): void {
    if (setters.onSettings) this.settingsEmit = (next) => setters.onSettings?.(next)
    if (setters.onStatus) this.statusEmit = (next) => setters.onStatus?.(next)
  }

  /** Re-subscribe to status updates. Returns an unsubscribe function. */
  subscribeSettings(callback: (settings: CloudSyncSettings) => void): () => void {
    this.settingsListeners.add(callback)
    if (this.currentSettings) callback(this.currentSettings)
    return () => {
      this.settingsListeners.delete(callback)
    }
  }

  setSettings(next: CloudSyncSettings): void {
    void this.persistAndApply(next)
  }

  async persistAndApply(next: CloudSyncSettings): Promise<void> {
    await saveCloudSyncSettings({
      enabled: next.enabled,
      gistId: next.gistId,
      lastError: next.lastError,
      lastSyncAt: next.lastSyncAt,
    })
    this.applySettings(next)
  }

  /** Schedule a debounced sync. */
  triggerSync(): void {
    if (!this.engine) return
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      void this.runOnce()
    }, this.debounceMs)
  }

  /** Bypass the debounce and run synchronously. */
  async runNow(): Promise<SyncResult | null> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    return await this.runOnce()
  }

  subscribe(callback: (snapshot: SyncStatusSnapshot) => void): () => void {
    this.listeners.add(callback)
    callback(this.status)
    return () => {
      this.listeners.delete(callback)
    }
  }

  snapshot(): SyncStatusSnapshot {
    return this.status
  }

  private rebuildEngine(settings: CloudSyncSettings): void {
    this.teardownEngine()
    try {
      const ports = buildSyncEnginePorts(platform, {
        accessToken: '',
        gistId: settings.gistId ?? '',
        deviceId: settings.deviceId,
        logger: createConsoleLogger('sync', 1_000),
        clock: systemClock,
      })
      this.engine = {
        storage: ports.storage,
        remote: ports.remote,
        service: new SyncService({
          storage: ports.storage,
          remote: ports.remote,
          deviceId: settings.deviceId,
          logger: ports.logger,
          clock: ports.clock,
        }),
        dirty: new DirtyTracker({ clock: ports.clock }),
      }
      ;(ports.remote as IpcRemoteStore & { lastGist?: string }).lastGist = settings.gistId
    } catch (error) {
      this.publish({ ...INITIAL_STATUS, status: 'error', lastError: describeError(error) })
      this.engine = null
    }
  }

  private bindMutationObserver(): void {
    if (this.baseUnsubscribe) return
    this.baseUnsubscribe = storage.subscribe((key, op) => {
      if (!this.engine) return
      if (key.startsWith('sync:')) return
      if (op === 'remove') this.engine.dirty.markDeleted(key)
      else this.engine.dirty.mark(key)
      this.triggerSync()
    })
  }

  private teardownEngine(): void {
    this.engine = null
    if (this.baseUnsubscribe) {
      this.baseUnsubscribe()
      this.baseUnsubscribe = null
    }
  }

  private async runOnce(): Promise<SyncResult | null> {
    if (this.currentPromise) {
      this.pending = true
      return await this.currentPromise
    }
    if (!this.engine) return null
    if (!this.currentSettings) return null

    const engine = this.engine
    this.publish({ ...this.status, status: 'syncing', inFlight: true })
    this.pending = false

    this.currentPromise = (async () => {
      try {
        const token = await this.getAccessToken()
        if (!token) throw new Error('No GitHub access token available')
        // Push the token into the closure-driven remote store so it sees a
        // fresh credential on every method call.
        ;(engine.remote as { setCredentials: (creds: { accessToken: string; gistId: string }) => void }).setCredentials(
          { accessToken: token, gistId: this.currentSettings?.gistId ?? '' }
        )
        const result = await engine.service.syncNow(engine.dirty.peek())
        engine.dirty.take()
        const lastSyncAt = Date.now()
        if (this.currentSettings) {
          this.currentSettings = { ...this.currentSettings, lastSyncAt, lastError: null }
          await saveCloudSyncSettings({ lastSyncAt, lastError: null })
          this.emitSettings(this.currentSettings)
        }
        this.publish({ status: 'success', lastSyncAt, lastError: null, inFlight: false })
        return result
      } catch (error) {
        const lastError = describeError(error)
        if (this.currentSettings) {
          this.currentSettings = { ...this.currentSettings, lastError }
          await saveCloudSyncSettings({ lastError })
          this.emitSettings(this.currentSettings)
        }
        this.publish({ status: 'error', lastSyncAt: this.status.lastSyncAt, lastError, inFlight: false })
        return null
      } finally {
        this.currentPromise = null
        if (this.pending && this.engine) {
          this.pending = false
          this.triggerSync()
        }
      }
    })()

    return await this.currentPromise
  }

  private publish(snapshot: SyncStatusSnapshot): void {
    this.status = snapshot
    this.statusEmit?.(snapshot)
    for (const listener of this.listeners) listener(snapshot)
  }

  private emitSettings(settings: CloudSyncSettings): void {
    this.settingsEmit?.(settings)
    for (const listener of this.settingsListeners) listener(settings)
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

let singleton: SyncController | null = null

export function getSyncController(deps: SyncControllerDeps): SyncController {
  if (!singleton) singleton = new SyncController(deps)
  return singleton
}

export function resetSyncControllerForTests(): void {
  singleton = null
}

export { saveCloudSyncSettings }
