import { describe, expect, it } from 'vitest'
import { decodeBody, encodeBody, formatCount } from './manuscriptText'

describe('scene body format', () => {
  it('writes the versioned body', () => {
    expect(encodeBody('雨')).toBe('{"v":1,"text":"雨"}')
  })

  it('reads its own output back', () => {
    expect(decodeBody(encodeBody('雨從黃昏'))).toBe('雨從黃昏')
  })

  it('reads a null body as empty text', () => {
    expect(decodeBody(null)).toBe('')
  })

  it('reads the legacy placeholder format', () => {
    expect(decodeBody('{"text":"舊格式"}')).toBe('舊格式')
  })

  it('returns null for a body it cannot decode', () => {
    expect(decodeBody('not json')).toBeNull()
    expect(decodeBody('"just a string"')).toBeNull()
    expect(decodeBody('{"text":42}')).toBeNull()
    expect(decodeBody('{"v":2,"text":"新格式"}')).toBeNull()
  })
})

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(38210)).toBe('38,210')
  })
})
