import { describe, expect, it } from 'vitest'
import { countWords, decodeBody, encodeBody, formatCount } from './manuscriptText'

describe('encodeBody and decodeBody', () => {
  it('round-trips text through the placeholder format', () => {
    const json = encodeBody('雨從黃昏開始\n"quoted"')
    expect(JSON.parse(json)).toEqual({ text: '雨從黃昏開始\n"quoted"' })
    expect(decodeBody(json)).toBe('雨從黃昏開始\n"quoted"')
  })

  it('reads null, invalid JSON and foreign shapes as empty', () => {
    expect(decodeBody(null)).toBe('')
    expect(decodeBody('not json')).toBe('')
    expect(decodeBody('{"doc":[]}')).toBe('')
    expect(decodeBody('{"text":3}')).toBe('')
    expect(decodeBody('null')).toBe('')
  })
})

describe('countWords', () => {
  it('counts each CJK character as one word', () => {
    expect(countWords('雨從黃昏開始')).toBe(6)
  })

  it('counts Latin and digit runs, keeping apostrophes and hyphens inside a word', () => {
    expect(countWords("Don't stop, well-known 42")).toBe(4)
  })

  it('does not count punctuation or whitespace', () => {
    expect(countWords('， 。 ！ ? … \n\t')).toBe(0)
    expect(countWords('')).toBe(0)
  })

  it('mixes CJK and Latin in one text', () => {
    expect(countWords('倉庫 Dock 7，油漆')).toBe(6)
  })
})

describe('formatCount', () => {
  it('groups thousands with commas', () => {
    expect(formatCount(4860)).toBe('4,860')
    expect(formatCount(0)).toBe('0')
  })
})
