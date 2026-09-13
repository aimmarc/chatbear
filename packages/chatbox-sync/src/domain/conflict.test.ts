import { describe, expect, it } from 'vitest'
import { resolveConflict } from './conflict'
import type { SyncConflict } from './conflict'

function conflict(local: Partial<SyncConflict>, remote: Partial<SyncConflict>): SyncConflict {
  return {
    id: 'session:1',
    kind: 'session',
    localUpdatedAt: 100,
    remoteUpdatedAt: 100,
    localHash: 'aaaa',
    remoteHash: 'bbbb',
    ...local,
    ...remote,
  }
}

describe('resolveConflict', () => {
  it('keeps the newer side', () => {
    expect(resolveConflict(conflict({ localUpdatedAt: 200, remoteUpdatedAt: 100 }))).toBe('local')
    expect(resolveConflict(conflict({ localUpdatedAt: 100, remoteUpdatedAt: 200 }))).toBe('remote')
  })

  it('is stable for the same input', () => {
    const input = conflict({ localHash: 'abcd', remoteHash: 'dcba' })
    expect(resolveConflict(input)).toBe(resolveConflict(input))
  })

  /**
   * The property that actually matters: two devices see the same pair of
   * versions with their local/remote roles swapped, and must not disagree.
   */
  it('agrees across devices when local and remote are swapped', () => {
    const hashes = [
      ['0000', 'ffff'],
      ['ffff', '0000'],
      ['1234', '5678'],
      ['aaaa', 'aaab'],
    ]

    for (const [hashA, hashB] of hashes) {
      // Device A holds version A locally, sees version B remotely.
      const onA = resolveConflict(conflict({ localHash: hashA, remoteHash: hashB }))
      // Device B holds version B locally, sees version A remotely.
      const onB = resolveConflict(conflict({ localHash: hashB, remoteHash: hashA }))

      const keptOnA = onA === 'local' ? hashA : hashB
      const keptOnB = onB === 'local' ? hashB : hashA

      expect(keptOnA).toBe(keptOnB)
    }
  })
})
