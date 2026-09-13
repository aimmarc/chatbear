import { describe, expect, it } from 'vitest'
import { diffManifests } from './diff'
import { createEmptyManifest } from './types'
import type { SyncItemMeta, SyncManifest } from './types'

function meta(id: string, overrides: Partial<SyncItemMeta> = {}): SyncItemMeta {
  return {
    id,
    kind: 'session',
    file: `sessions/${id}.json`,
    updatedAt: 1000,
    hash: 'aaaaaaaa',
    deleted: false,
    ...overrides,
  }
}

function manifest(items: SyncItemMeta[], deviceId = 'A'): SyncManifest {
  const result = createEmptyManifest(deviceId, 0)
  for (const item of items) result.items[item.id] = item
  return result
}

describe('diffManifests', () => {
  it('downloads items that only exist remotely', () => {
    const plan = diffManifests(manifest([]), manifest([meta('session:1')], 'B'))
    expect(plan.toDownload).toEqual(['session:1'])
    expect(plan.toUpload).toEqual([])
  })

  it('uploads items that only exist locally', () => {
    const plan = diffManifests(manifest([meta('session:1')]), manifest([], 'B'))
    expect(plan.toUpload).toEqual(['session:1'])
    expect(plan.toDownload).toEqual([])
  })

  it('does nothing when hashes match, even if timestamps differ', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { updatedAt: 100 })]),
      manifest([meta('session:1', { updatedAt: 999 })], 'B')
    )
    expect(plan).toEqual({ toDownload: [], toUpload: [], conflicts: [] })
  })

  it('uploads when local is newer', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { updatedAt: 200, hash: 'local' })]),
      manifest([meta('session:1', { updatedAt: 100, hash: 'remote' })], 'B')
    )
    expect(plan.toUpload).toEqual(['session:1'])
    expect(plan.toDownload).toEqual([])
  })

  it('downloads when remote is newer', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { updatedAt: 100, hash: 'local' })]),
      manifest([meta('session:1', { updatedAt: 200, hash: 'remote' })], 'B')
    )
    expect(plan.toDownload).toEqual(['session:1'])
  })

  it('reports a conflict when timestamps tie but content differs', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { hash: 'local' })]),
      manifest([meta('session:1', { hash: 'remote' })], 'B')
    )
    expect(plan.conflicts).toHaveLength(1)
    expect(plan.conflicts[0]).toMatchObject({ id: 'session:1', localHash: 'local', remoteHash: 'remote' })
    expect(plan.toDownload).toEqual([])
    expect(plan.toUpload).toEqual([])
  })

  it('does not resurrect a remotely deleted item', () => {
    const plan = diffManifests(manifest([]), manifest([meta('session:1', { deleted: true })], 'B'))
    expect(plan.toDownload).toEqual([])
  })

  it('does not upload an item that was deleted locally and never synced', () => {
    const plan = diffManifests(manifest([meta('session:1', { deleted: true })]), manifest([], 'B'))
    expect(plan.toUpload).toEqual([])
  })

  it('downloads a newer remote deletion over a stale local copy', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { updatedAt: 100, hash: 'local' })]),
      manifest([meta('session:1', { updatedAt: 200, hash: 'gone', deleted: true })], 'B')
    )
    expect(plan.toDownload).toEqual(['session:1'])
  })

  it('ignores items deleted on both sides', () => {
    const plan = diffManifests(
      manifest([meta('session:1', { deleted: true, hash: 'x' })]),
      manifest([meta('session:1', { deleted: true, hash: 'y' })], 'B')
    )
    expect(plan).toEqual({ toDownload: [], toUpload: [], conflicts: [] })
  })
})
