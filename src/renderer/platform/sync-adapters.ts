/** biome-ignore-all lint/suspicious/noExplicitAny: <any> */

import type { RemoteStorePort, SyncClockPort, SyncLoggerPort, SyncStoragePort } from '@chatbox/sync'
import { systemClock, noopLogger } from '@chatbox/sync/ports'
import type { Platform, SyncBridge } from './interfaces'

/**
 * Wraps the platform's KV store (IndexedDB or electron-store) as the engine's
 * `SyncStoragePort`. `chat-sessions`, `session:*` and `myCopilots` live in
 * IndexedDB on desktop, while `settings` / `configs` live in the main process
 * `electron-store` (desktop) or IndexedDB (web). Both go through the same
 * platform API surface so a single adapter covers them all.
 */
export class PlatformSyncStorage implements SyncStoragePort {
  constructor(private readonly platform: Platform) {}

  async get<T = unknown>(key: string): Promise<T | null> {
    const raw = await this.platform.getStoreValue(key)
    return raw === undefined ? null : (raw as T)
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    await this.platform.setStoreValue(key, value)
  }

  async remove(key: string): Promise<void> {
    await this.platform.delStoreValue(key)
  }

  async keys(): Promise<string[]> {
    return this.platform.getAllStoreKeys()
  }
}

/**
 * Routes the engine's `RemoteStorePort` calls through the main process, which
 * holds the GitHub access token for the duration of a single call only.
 *
 * The `credentials` snapshot is read once per method invocation so callers can
 * rotate tokens without rebuilding the bridge. `setCredentials` updates the
 * closure in-place; `lastGist` is exposed so the controller can decide whether
 * re-applying settings requires a full rebuild.
 */
export class IpcRemoteStore implements RemoteStorePort {
  /** Probe-only field so callers can cheaply compare gist ids. */
  lastGist: string | undefined

  constructor(
    private readonly bridge: SyncBridge,
    private currentCredentials: () => { accessToken: string; gistId: string }
  ) {
    this.lastGist = currentCredentials().gistId || undefined
  }

  setCredentials(credentials: { accessToken: string; gistId: string }): void {
    this.currentCredentials = () => credentials
    this.lastGist = credentials.gistId || undefined
  }

  async getManifest(): ReturnType<RemoteStorePort['getManifest']> {
    return this.bridge.readManifest(this.currentCredentials())
  }

  async getItems(files: string[]): ReturnType<RemoteStorePort['getItems']> {
    return this.bridge.readFiles({ ...this.currentCredentials(), files })
  }

  async putItems(files: Record<string, string | null>): ReturnType<RemoteStorePort['putItems']> {
    const result = await this.bridge.writeFiles({ ...this.currentCredentials(), files })
    return { updatedAt: result.updatedAt }
  }
}

export interface BuildSyncEngineOptions {
  accessToken: string
  gistId: string
  /** Stable per-installation id used to attribute the manifest's deviceId. */
  deviceId: string
  logger?: SyncLoggerPort
  clock?: SyncClockPort
}

/**
 * Assembles the dependencies the engine needs from a platform instance and a
 * GitHub credentials snapshot. Renderer callers plug the result straight into
 * `new SyncService(...)` (re-exported as `SyncService` from `@chatbox/sync`).
 */
export function buildSyncEnginePorts(platform: Platform, options: BuildSyncEngineOptions) {
  if (!platform.syncBridge) {
    throw new Error('Current platform does not implement SyncBridge; sync is unavailable here.')
  }
  return {
    storage: new PlatformSyncStorage(platform),
    remote: new IpcRemoteStore(platform.syncBridge, () => ({
      accessToken: options.accessToken,
      gistId: options.gistId,
    })),
    logger: options.logger ?? noopLogger,
    clock: options.clock ?? systemClock,
    deviceId: options.deviceId,
  }
}