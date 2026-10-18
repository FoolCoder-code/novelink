import { describe, expect, it } from 'vitest'
import { isSha256Hex, sha256Matches } from './sha256'

const DIGEST = 'a'.repeat(64)

describe('isSha256Hex', () => {
  it('accepts 64 hex characters in either case', () => {
    expect(isSha256Hex(DIGEST)).toBe(true)
    expect(isSha256Hex('ABCDEF0123456789'.repeat(4))).toBe(true)
  })

  it('rejects short, long or non-hex values', () => {
    expect(isSha256Hex('a'.repeat(63))).toBe(false)
    expect(isSha256Hex('a'.repeat(65))).toBe(false)
    expect(isSha256Hex('g'.repeat(64))).toBe(false)
    expect(isSha256Hex('')).toBe(false)
  })
})

describe('sha256Matches', () => {
  it('matches equal digests regardless of case', () => {
    expect(sha256Matches(DIGEST, DIGEST.toUpperCase())).toBe(true)
  })

  it('rejects a different digest', () => {
    expect(sha256Matches(DIGEST, 'b'.repeat(64))).toBe(false)
  })

  it('never matches a malformed digest, even when both sides are equal', () => {
    expect(sha256Matches('abc', 'abc')).toBe(false)
  })
})
