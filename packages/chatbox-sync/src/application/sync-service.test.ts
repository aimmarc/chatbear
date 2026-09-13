import { describe, expect, it } from 'vitest'
import { sanitizeManifest, SYNC_MANIFEST_FILE } from '../domain/types'
import { createFixedClock } from '../ports/clock'
import type { RemotePutResult, RemoteStorePort } from '../ports/remote-store'
import type { SyncStoragePort } from '../ports/storage'
import { SyncService } from './sync-service'

class MemoryStorage implements SyncStoragePort {
  readonly data = new Map<string, unknown>()

  async get<T>(key: string): Promise<T | null> {
    return (this.data.has(key) ? (this.data.get(key) as T) : null) as T | null
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.data.set(key, value)
  }
  async remove(key: string): Promise<void> {
    this.data.delete(key)
  }
  async keys(): Promise<string[]> {
    return [...this.data.keys()]
  }
}

class MemoryRemoteStore implements RemoteStorePort {
  files = new Map<string, string>()
  putCalls = 0

  async getManifest() {
    const raw = this.files.get(SYNC_MANIFEST_FILE)
    return raw ? sanitizeManifest(JSON.parse(raw)) : null
  }
  async getItems(files: string[]) {
    const result: Record<string, string | null> = {}
    for (const file of files) result[file] = this.files.get(file) ?? null
    return result
  }
  async putItems(files: Record<string, string | null>): Promise<RemotePutResult> {
    this.putCalls += 1
    for (const [file, content] of Object.entries(files)) {
      if (content === null) this.files.delete(file)
      else this.files.set(file, content)
    }
    return { updatedAt: 5_000_000 }
  }
}

function makeService(deviceId: string, storage: MemoryStorage, remote: MemoryRemoteStore, time: number) {
  return new SyncService({ storage, remote, deviceId, clock: createFixedClock(time) })
}

function messagesOf(value: unknown): string[] {
  const messages = (value as { messages?: { id: string }[] } | null)?.messages ?? []
  return messages.map((message) => message.id).sort()
}

describe('SyncService', () => {
  it('uploads every syncable key on a cold start', async () => {
    const remote = new MemoryRemoteStore()
    const storage = new MemoryStorage()
    await storage.set('settings', { language: 'zh' })
    await storage.set('session:s1', { id: 's1', messages: [{ id: 'm1', timestamp: 100 }] })
    await storage.set('authInfo', { token: 'should-stay-local' })

    const result = await makeService('A', storage, remote, 1_000_000).syncNow()

    expect(result.uploaded).toBe(2)
    expect(remote.files.has('settings.json')).toBe(true)
    expect(remote.files.has('sessions/s1.json')).toBe(true)
    expect([...remote.files.keys()].some((file) => file.includes('authInfo'))).toBe(false)
  })

  it('never uploads api keys', async () => {
    const remote = new MemoryRemoteStore()
    const storage = new MemoryStorage()
    await storage.set('settings', {
      providers: { openai: { apiKey: 'sk-secret-123' } },
      licenseKey: 'LICENSE-9',
      language: 'zh',
    })

    await makeService('A', storage, remote, 1_000_000).syncNow()

    const uploaded = remote.files.get('settings.json') ?? ''
    expect(uploaded).not.toContain('sk-secret-123')
    expect(uploaded).not.toContain('LICENSE-9')
    expect(uploaded).toContain('zh')
  })

  it('pulls an existing session onto a second device', async () => {
    const remote = new MemoryRemoteStore()

    const storageA = new MemoryStorage()
    await storageA.set('session:s1', { id: 's1', name: 'chat on A', messages: [{ id: 'm1', timestamp: 100 }] })
    await makeService('A', storageA, remote, 1_000_000).syncNow()

    const storageB = new MemoryStorage()
    const result = await makeService('B', storageB, remote, 2_000_000).syncNow()

    expect(result.downloaded).toBe(1)
    const session = await storageB.get<{ name: string }>('session:s1')
    expect(session?.name).toBe('chat on A')
  })

  it('keeps messages written offline on both devices', async () => {
    const remote = new MemoryRemoteStore()

    const storageA = new MemoryStorage()
    await storageA.set('session:s1', { id: 's1', messages: [{ id: 'm1', timestamp: 100 }] })
    await makeService('A', storageA, remote, 1_000_000).syncNow()

    // Device B was used offline. Identical derived timestamp => a real conflict,
    // so whichever side wins, neither message may disappear.
    const storageB = new MemoryStorage()
    await storageB.set('session:s1', { id: 's1', messages: [{ id: 'm2', timestamp: 100 }] })
    await makeService('B', storageB, remote, 1_000_000).syncNow()

    expect(messagesOf(await storageB.get('session:s1'))).toEqual(['m1', 'm2'])

    const remoteSession = JSON.parse(remote.files.get('sessions/s1.json') ?? '{}')
    expect(messagesOf(remoteSession)).toEqual(['m1', 'm2'])
  })

  it('converges instead of re-conflicting on the next pass', async () => {
    const remote = new MemoryRemoteStore()

    const storageA = new MemoryStorage()
    await storageA.set('session:s1', { id: 's1', messages: [{ id: 'm1', timestamp: 100 }] })
    const serviceA = makeService('A', storageA, remote, 1_000_000)
    await serviceA.syncNow()

    const storageB = new MemoryStorage()
    await storageB.set('session:s1', { id: 's1', messages: [{ id: 'm2', timestamp: 100 }] })
    const serviceB = makeService('B', storageB, remote, 1_000_000)
    const first = await serviceB.syncNow()
    expect(first.conflicts).toBe(1)

    // A syncs again: it must settle, not bounce the same conflict back.
    const second = await serviceA.syncNow()
    expect(second.conflicts).toBe(0)
    expect(messagesOf(await storageA.get('session:s1'))).toEqual(['m1', 'm2'])
  })

  it('propagates a deletion as a tombstone', async () => {
    const remote = new MemoryRemoteStore()

    const storageA = new MemoryStorage()
    await storageA.set('session:s1', { id: 's1', messages: [{ id: 'm1', timestamp: 100 }] })
    const serviceA = makeService('A', storageA, remote, 1_000_000)
    await serviceA.syncNow()

    const storageB = new MemoryStorage()
    const serviceB = makeService('B', storageB, remote, 2_000_000)
    await serviceB.syncNow()
    expect(await storageB.get('session:s1')).not.toBeNull()

    await storageA.remove('session:s1')
    await serviceA.syncNow([{ id: 'session:s1', updatedAt: 1_500_000, deleted: true }])

    await serviceB.syncNow()
    expect(await storageB.get('session:s1')).toBeNull()
  })

  it('issues no write request when nothing changed', async () => {
    const remote = new MemoryRemoteStore()
    const storage = new MemoryStorage()
    await storage.set('session:s1', { id: 's1', messages: [{ id: 'm1', timestamp: 100 }] })

    const service = makeService('A', storage, remote, 1_000_000)
    await service.syncNow()
    const calls = remote.putCalls

    const result = await service.syncNow()

    expect(result.downloaded).toBe(0)
    expect(result.uploaded).toBe(0)
    expect(remote.putCalls).toBe(calls)
  })
})
