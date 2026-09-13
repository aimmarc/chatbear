import { describe, expect, it } from 'vitest'
import { keepLocal, mergeById, mergeMessages, newerBy } from './merge'

interface Message {
  id: string
  text: string
  timestamp: number
}

const byTime = newerBy<Message>((message) => message.timestamp)

describe('mergeById', () => {
  it('unions disjoint lists', () => {
    const merged = mergeById([{ id: 'a' }], [{ id: 'b' }], keepLocal)
    expect(merged.map((item) => item.id).sort()).toEqual(['a', 'b'])
  })

  it('does not duplicate shared ids', () => {
    const merged = mergeById([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }], keepLocal)
    expect(merged).toHaveLength(3)
  })

  it('defers to the prefer function on overlap', () => {
    const merged = mergeById<Message>(
      [{ id: 'a', text: 'local', timestamp: 10 }],
      [{ id: 'a', text: 'remote', timestamp: 20 }],
      byTime
    )
    expect(merged[0].text).toBe('remote')
  })
})

describe('mergeMessages', () => {
  it('keeps messages written on either device while offline', () => {
    const local: Message[] = [{ id: 'm2', text: 'from laptop', timestamp: 200 }]
    const remote: Message[] = [{ id: 'm1', text: 'from desktop', timestamp: 100 }]

    const merged = mergeMessages(local, remote, (message) => message.timestamp)

    expect(merged.map((message) => message.id)).toEqual(['m1', 'm2'])
  })

  it('restores chronological order regardless of input order', () => {
    const local: Message[] = [{ id: 'm3', text: 'c', timestamp: 300 }]
    const remote: Message[] = [
      { id: 'm1', text: 'a', timestamp: 100 },
      { id: 'm2', text: 'b', timestamp: 200 },
    ]

    const merged = mergeMessages(local, remote, (message) => message.timestamp)
    expect(merged.map((message) => message.timestamp)).toEqual([100, 200, 300])
  })

  it('prefers the newer version of an edited message', () => {
    const local: Message[] = [{ id: 'm1', text: 'edited', timestamp: 150 }]
    const remote: Message[] = [{ id: 'm1', text: 'original', timestamp: 100 }]

    const merged = mergeMessages(local, remote, (message) => message.timestamp)
    expect(merged).toHaveLength(1)
    expect(merged[0].text).toBe('edited')
  })

  it('preserves input order for messages without usable timestamps', () => {
    const local: Message[] = [
      { id: 'a', text: 'first', timestamp: Number.NaN },
      { id: 'b', text: 'second', timestamp: Number.NaN },
    ]
    const merged = mergeMessages(local, [], () => Number.NaN)
    expect(merged.map((message) => message.id)).toEqual(['a', 'b'])
  })
})
