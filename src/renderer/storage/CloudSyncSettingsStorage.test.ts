import BaseStorage from '@/storage/BaseStorage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/utils', () => ({
  getLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}))

vi.mock('@/storage/BaseStorage', () => {
  return {
    default: class FakeBaseStorage {
      async getItem<T>(_key: string, _initial?: T): Promise<T> {
        return undefined as unknown as T
      }
      async setItem<T>(_key: string, _value: T): Promise<void> {}
      async removeItem(_key: string): Promise<void> {}
      async getAll(): Promise<Record<string, unknown>> {
        return {}
      }
      async setAll(_data: Record<string, unknown>): Promise<void> {}
    },
  }
})

vi.mock('@/storage', () => {
  // The default export of this module is the storage singleton. Tests use
  // `bindStorage()` to install a MemoryKv into the CloudSyncSettingsStorage
  // module without going through this mock.
  return {
    default: {
      async getItem() {
        return null
      },
      async setItem() {},
      async removeItem() {},
    },
  }
})

import {
  bindStorage,
  CLOUD_SYNC_STORAGE_KEYS,
  DEFAULT_CLOUD_SYNC_SETTINGS,
  load,
  save,
} from './CloudSyncSettingsStorage'

class MemoryKv extends BaseStorage {
  store = new Map<string, string>()

  async getItem<T>(key: string, _initial?: T): Promise<T> {
    return (this.store.has(key) ? (this.store.get(key) as unknown as T) : (undefined as unknown as T))
  }

  async setItem<T>(key: string, value: T): Promise<void> {
    this.store.set(key, String(value))
  }

  async removeItem(key: string): Promise<void> {
    this.store.delete(key)
  }
}

const shared = new MemoryKv()

async function withStorage<T>(fn: () => Promise<T>): Promise<T> {
  bindStorage(shared)
  return await fn()
}

beforeEach(() => {
  shared.store.clear()
})

afterEach(() => {
  bindStorage(null)
  shared.store.clear()
})

describe('CloudSyncSettingsStorage', () => {
  it('returns defaults on a fresh storage', async () => {
    await withStorage(async () => {
      const settings = await load()
      expect(settings.enabled).toBe(false)
      expect(settings.gistId).toBeNull()
      expect(settings.deviceId).toMatch(/^dev-/)
      expect(settings.lastSyncAt).toBeNull()
      expect(settings.lastError).toBeNull()
    })
  })

  it('roundtrips a partial save', async () => {
    await withStorage(async () => {
      await save({ enabled: true, gistId: 'abc' })
      const stored = await load()
      expect(stored.enabled).toBe(true)
      expect(stored.gistId).toBe('abc')
      expect(stored.deviceId).toMatch(/^dev-/)
      expect(stored.lastError).toBeNull()
    })
  })

  it('preserves the same deviceId across reloads', async () => {
    let firstId = ''
    await withStorage(async () => {
      const loaded = await load()
      firstId = loaded.deviceId
      await save({ gistId: 'x' })
    })
    await withStorage(async () => {
      const reloaded = await load()
      expect(reloaded.deviceId).toBe(firstId)
    })
  })

  it('clears lastError when explicitly null', async () => {
    await withStorage(async () => {
      await save({ lastError: 'old-error' })
      expect((await load()).lastError).toBe('old-error')
      await save({ lastError: null })
      expect((await load()).lastError).toBeNull()
    })
  })

  it('removes the underlying key when an empty string is saved', async () => {
    await withStorage(async () => {
      await save({ gistId: '' })
      expect((await load()).gistId).toBeNull()
    })
  })
})

describe('DEFAULT_CLOUD_SYNC_SETTINGS', () => {
  it('exposes the safe defaults', () => {
    expect(DEFAULT_CLOUD_SYNC_SETTINGS.enabled).toBe(false)
    expect(DEFAULT_CLOUD_SYNC_SETTINGS.gistId).toBeNull()
    expect(DEFAULT_CLOUD_SYNC_SETTINGS.lastSyncAt).toBeNull()
    expect(DEFAULT_CLOUD_SYNC_SETTINGS.lastError).toBeNull()
  })
})

describe('CLOUD_SYNC_STORAGE_KEYS', () => {
  it('exposes the storage key namespace', () => {
    expect(CLOUD_SYNC_STORAGE_KEYS.enabled).toBe('sync:enabled')
    expect(CLOUD_SYNC_STORAGE_KEYS.gistId).toBe('sync:gistId')
    expect(CLOUD_SYNC_STORAGE_KEYS.deviceId).toBe('sync:deviceId')
    expect(CLOUD_SYNC_STORAGE_KEYS.lastSyncAt).toBe('sync:lastSyncAt')
    expect(CLOUD_SYNC_STORAGE_KEYS.lastError).toBe('sync:lastError')
  })
})
