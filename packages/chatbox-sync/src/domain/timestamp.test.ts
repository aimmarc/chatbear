import { describe, expect, it } from 'vitest'
import { deriveSessionUpdatedAt, deriveUpdatedAt } from './timestamp'

describe('deriveSessionUpdatedAt', () => {
  it('uses the newest message timestamp', () => {
    const session = {
      id: 's1',
      messages: [
        { id: 'm1', timestamp: 100 },
        { id: 'm2', timestamp: 350 },
        { id: 'm3', timestamp: 200 },
      ],
    }
    expect(deriveSessionUpdatedAt(session, 9999)).toBe(350)
  })

  it('prefers updatedAt over timestamp when a message was edited', () => {
    const session = { messages: [{ id: 'm1', timestamp: 100, updatedAt: 500 }] }
    expect(deriveSessionUpdatedAt(session, 9999)).toBe(500)
  })

  it('falls back when there are no messages', () => {
    expect(deriveSessionUpdatedAt({ messages: [] }, 4242)).toBe(4242)
  })

  it('falls back when no message carries a timestamp', () => {
    expect(deriveSessionUpdatedAt({ messages: [{ id: 'm1' }, { id: 'm2' }] }, 4242)).toBe(4242)
  })

  it('falls back for malformed input', () => {
    expect(deriveSessionUpdatedAt(null, 4242)).toBe(4242)
    expect(deriveSessionUpdatedAt('nope', 4242)).toBe(4242)
    expect(deriveSessionUpdatedAt({ messages: 'not-an-array' }, 4242)).toBe(4242)
  })
})

describe('deriveUpdatedAt', () => {
  it('derives only for sessions', () => {
    const settings = { language: 'zh' }
    expect(deriveUpdatedAt('settings', settings, 77)).toBe(77)
    expect(deriveUpdatedAt('session', { messages: [{ id: 'm1', timestamp: 500 }] }, 77)).toBe(500)
  })
})
