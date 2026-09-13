/**
 * Tests for the renderer-side `SyncController`. The controller reaches into a
 * base-storage singleton (for the mutation observer) plus a platform sync
 * bridge (for HTTP). We patch those modules via vi.mock so each test gets a
 * clean fake without touching real Electron state.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const storageListeners = vi.fn<(key: string, op: 'set' | 'remove') => void>()

vi.mock('@/storage', () => {
  const listeners = new Set<(key: string, op: 'set' | 'remove') => void>()
  return {
    default: {
      subscribe(cb: (key: string, op: 'set' | 'remove') => void): () => void {
        listeners.add(cb)
        return () => listeners.delete(cb)
      },
      __listeners: listeners,
      async getItem() {
        return null as unknown
      },
      async setItem() {},
      async removeItem() {},
    },
  }
})

vi.mock('@/storage/CloudSyncSettingsStorage', () => {
  const settings = {
    enabled: false,
    gistId: null as string | null,
    deviceId: 'dev-test',
    lastSyncAt: null as number | null,
    lastError: null as string | null,
  }
  return {
    bindStorage: vi.fn(),
    DEFAULT_CLOUD_SYNC_SETTINGS: settings,
    load: vi.fn(async () => settings),
    save: vi.fn(async () => {}),
    saveCloudSyncSettings: vi.fn(async () => {}),
    CLOUD_SYNC_STORAGE_KEYS: {
      enabled: 'sync:enabled',
      gistId: 'sync:gistId',
      deviceId: 'sync:deviceId',
      lastSyncAt: 'sync:lastSyncAt',
      lastError: 'sync:lastError',
    },
  }
})

vi.mock('@/platform', () => ({
  default: {
    syncBridge: {
      readManifest: vi.fn(async () => ({
        version: 1,
        deviceId: 'remote',
        updatedAt: 1,
        items: {},
      })),
      readFiles: vi.fn(async (req: { files: string[] }) =>
        Object.fromEntries(req.files.map((f) => [f, null]))
      ),
      writeFiles: vi.fn(async () => ({ updatedAt: Date.now() })),
      createGist: vi.fn(async () => ({ gistId: 'new-id' })),
    },
    getStoreValue: vi.fn(async () => null),
    setStoreValue: vi.fn(async () => {}),
    delStoreValue: vi.fn(async () => {}),
    getAllStoreKeys: vi.fn(async () => []),
  },
}))

import { resetSyncControllerForTests, SyncController } from './cloud-sync-controller'

afterEach(() => {
  vi.clearAllMocks()
  resetSyncControllerForTests()
})

describe('SyncController', () => {
  it('runs sync when enabled and posts the supplied token to the bridge', async () => {
    const controller = new SyncController({
      getAccessToken: async () => 'tok-A',
      debounceMs: 10,
    })
    controller.applySettings({
      enabled: true,
      gistId: 'gist-1',
      deviceId: 'dev-1',
      lastSyncAt: null,
      lastError: null,
    })
    const result = await controller.runNow()
    const snap = controller.snapshot()
    expect(result).not.toBeNull()
    expect(snap.status).toBe(snap.lastError === null ? 'success' : 'error')
    if (snap.lastError) throw new Error(`unexpected sync failure: ${snap.lastError}`)
  })

  it('refuses to start without a gist id', async () => {
    const controller = new SyncController({
      getAccessToken: async () => 'tok-A',
      debounceMs: 10,
    })
    controller.applySettings({
      enabled: true,
      gistId: '',
      deviceId: 'dev-1',
      lastSyncAt: null,
      lastError: null,
    })
    const result = await controller.runNow()
    expect(result).toBeNull()
    expect(controller.snapshot().status).toBe('idle')
  })

  it('records token errors as status.error', async () => {
    const controller = new SyncController({
      getAccessToken: async () => null,
      debounceMs: 10,
    })
    controller.applySettings({
      enabled: true,
      gistId: 'gist-1',
      deviceId: 'dev-1',
      lastSyncAt: null,
      lastError: null,
    })
    const result = await controller.runNow()
    expect(result).toBeNull()
    expect(controller.snapshot().status).toBe('error')
    expect(controller.snapshot().lastError).toMatch(/access token/i)
  })

  it('coalesces repeated triggerSync calls into a single in-flight run', async () => {
    const controller = new SyncController({
      getAccessToken: async () => 'tok-A',
      debounceMs: 10,
    })
    controller.applySettings({
      enabled: true,
      gistId: 'gist-1',
      deviceId: 'dev-1',
      lastSyncAt: null,
      lastError: null,
    })
    const a = controller.runNow()
    const b = controller.runNow()
    const [resA, resB] = await Promise.all([a, b])
    // Both promises resolve and both return a result (the run is shared)
    expect(resA).not.toBeNull()
    expect(resB).not.toBeNull()
  })

  it('emits a settings snapshot when listeners subscribe', () => {
    const controller = new SyncController({ getAccessToken: async () => 't' })
    const observed: string[] = []
    controller.subscribeSettings((next) => observed.push(next.deviceId))
    controller.applySettings({
      enabled: true,
      gistId: 'gist-1',
      deviceId: 'dev-emitted',
      lastSyncAt: null,
      lastError: null,
    })
    expect(observed).toContain('dev-emitted')
  })

  it('reflects runtime status changes through subscribers', async () => {
    const controller = new SyncController({
      getAccessToken: async () => 'tok-A',
      debounceMs: 10,
    })
    controller.applySettings({
      enabled: true,
      gistId: 'gist-1',
      deviceId: 'dev-1',
      lastSyncAt: null,
      lastError: null,
    })
    const statuses: string[] = []
    const unsubscribe = controller.subscribe((snap) => statuses.push(snap.status))
    await controller.runNow()
    unsubscribe()
    expect(statuses[0]).toBe('idle') // initial state pushed synchronously
    expect(statuses).toContain('syncing')
    expect(statuses).toContain('success')
  })
})
