import { describe, expect, it } from 'vitest'
import { hashString, hashValue, stableStringify } from './hash'

describe('stableStringify', () => {
  it('is independent of key insertion order', () => {
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }))
  })

  it('is stable for nested structures', () => {
    const left = { z: [{ q: 1, p: 2 }], a: { y: 1, x: 2 } }
    const right = { a: { x: 2, y: 1 }, z: [{ p: 2, q: 1 }] }
    expect(stableStringify(left)).toBe(stableStringify(right))
  })

  it('drops undefined values so optional fields do not create false conflicts', () => {
    expect(stableStringify({ a: 1, b: undefined })).toBe(stableStringify({ a: 1 }))
  })

  it('distinguishes different content', () => {
    expect(stableStringify({ a: 1 })).not.toBe(stableStringify({ a: 2 }))
  })
})

describe('hashValue', () => {
  it('matches for logically equal objects regardless of key order', () => {
    expect(hashValue({ a: 1, b: { c: 2, d: 3 } })).toBe(hashValue({ b: { d: 3, c: 2 }, a: 1 }))
  })

  it('changes when content changes', () => {
    expect(hashValue({ a: 1 })).not.toBe(hashValue({ a: 2 }))
  })

  it('returns an 8 character hex digest', () => {
    expect(hashString('chatbox')).toMatch(/^[0-9a-f]{8}$/)
  })
})
