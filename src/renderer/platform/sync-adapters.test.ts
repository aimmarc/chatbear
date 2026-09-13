import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SyncIpcChannels } from '@shared/sync'
import type { Platform } from './interfaces'
import { buildSyncEnginePorts, IpcRemoteStore, PlatformSyncStorage } from './sync-adapters'

function makePlatform(overrides: Partial<Platform> = {}): Platform {
  const store = new Map<string, unknown>()
  return {
    type: 'desktop',
    isDesktopLike: true,
    exporter: undefined as never,
    syncBridge: {
      readManifest: vi.fn(async () => null),
      readFiles: vi.fn(async () => ({})),
      writeFiles: vi.fn(async () => ({ updatedAt: 1 })),
      createGist: vi.fn(async () => ({ gistId: 'g1' })),
    },
    async getStoreValue(key: string) {
      return store.get(key) ?? null
    },
    async setStoreValue(key: string, value: unknown) {
      store.set(key, value)
    },
    async delStoreValue(key: string) {
      store.delete(key)
    },
    async getAllStoreKeys() {
      return Array.from(store.keys())
    },
    ...overrides,
  } as Platform
}

describe('PlatformSyncStorage', () => {
  it('round-trips a value through the underlying store', async () => {
    const platform = makePlatform()
    const storage = new PlatformSyncStorage(platform)
    await storage.set('foo', { bar: 1 })
    expect(await storage.get<{ bar: number }>('foo')).toEqual({ bar: 1 })
    expect(await storage.keys()).toContain('foo')
    await storage.remove('foo')
    expect(await storage.get('foo')).toBeNull()
  })

  it('returns null for missing keys', async () => {
    const storage = new PlatformSyncStorage(makePlatform())
    expect(await storage.get('missing')).toBeNull()
  })
})

describe('IpcRemoteStore', () => {
  it('forwards getManifest to the bridge with current credentials', async () => {
    const platform = makePlatform()
    const remote = new IpcRemoteStore(platform.syncBridge!, () => ({ accessToken: 'tok', gistId: 'gid' }))
    await remote.getManifest()
    expect(platform.syncBridge!.readManifest).toHaveBeenCalledWith({ accessToken: 'tok', gistId: 'gid' })
  })

  it('attaches the file list on getItems', async () => {
    const platform = makePlatform()
    const remote = new IpcRemoteStore(platform.syncBridge!, () => ({ accessToken: 'tok', gistId: 'gid' }))
    await remote.getItems(['sessions/a.json'])
    expect(platform.syncBridge!.readFiles).toHaveBeenCalledWith({
      accessToken: 'tok',
      gistId: 'gid',
      files: ['sessions/a.json'],
    })
  })

  it('renames the updatedAt field on putItems', async () => {
    const platform = makePlatform()
    const remote = new IpcRemoteStore(platform.syncBridge!, () => ({ accessToken: 'tok', gistId: 'gid' }))
    const result = await remote.putItems({ 'a.json': 'x' })
    expect(result).toEqual({ updatedAt: 1 })
  })

  it('picks up credential rotation between calls', async () => {
    const platform = makePlatform()
    let token = 'tok-1'
    const remote = new IpcRemoteStore(platform.syncBridge!, () => ({ accessToken: token, gistId: 'gid' }))
    await remote.getManifest()
    token = 'tok-2'
    await remote.getManifest()
    const calls = (platform.syncBridge!.readManifest as ReturnType<typeof vi.fn>).mock.calls
    expect(calls[0][0]).toMatchObject({ accessToken: 'tok-1' })
    expect(calls[1][0]).toMatchObject({ accessToken: 'tok-2' })
  })
})

describe('buildSyncEnginePorts', () => {
  it('throws when the platform has no syncBridge', () => {
    expect(() =>
      buildSyncEnginePorts(makePlatform({ syncBridge: undefined }) as Platform, {
        accessToken: 't',
        gistId: 'g',
        deviceId: 'd',
      })
    ).toThrow(/sync is unavailable/)
  })

  it('returns the four ports plus deviceId', () => {
    const ports = buildSyncEnginePorts(makePlatform(), { accessToken: 't', gistId: 'g', deviceId: 'd-1' })
    expect(ports.deviceId).toBe('d-1')
    expect(ports.storage).toBeInstanceOf(PlatformSyncStorage)
    expect(ports.remote).toBeInstanceOf(IpcRemoteStore)
    expect(typeof ports.logger.log).toBe('function')
    expect(typeof ports.clock.now).toBe('function')
  })

  it('reuses the SyncIpcChannels names on the wire', () => {
    // Smoke test: ensure the shared constants haven't drifted.
    expect(SyncIpcChannels.READ_MANIFEST).toBe('sync:read-manifest')
    expect(SyncIpcChannels.READ_FILES).toBe('sync:read-files')
    expect(SyncIpcChannels.WRITE_FILES).toBe('sync:write-files')
    expect(SyncIpcChannels.CREATE_GIST).toBe('sync:create-gist')
  })
})

beforeEach(() => {
  vi.clearAllMocks()
})