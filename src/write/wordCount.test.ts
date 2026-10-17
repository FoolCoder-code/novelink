import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  countText,
  countWithoutPunct,
  splitGraphemes,
  splitGraphemesFallback,
} from './wordCount'

interface Vector {
  name: string
  text: string
  withPunct: number
  withoutPunct: number
}

const vectors: Vector[] = JSON.parse(
  readFileSync(join(process.cwd(), 'src/write/wordCount.vectors.json'), 'utf8'),
)

describe('countText shared vectors', () => {
  it.each(vectors)('$name', ({ text, withPunct, withoutPunct }) => {
    expect(countText(text)).toEqual({ withPunct, withoutPunct })
  })
})

describe('countText', () => {
  it('returns both figures under the documented keys', () => {
    expect(Object.keys(countText('a'))).toEqual(['withPunct', 'withoutPunct'])
  })

  it('counts a long Latin paragraph by letters with punctuation and by runs without', () => {
    const text = 'It was the best of times, it was the worst of times.'
    expect(countText(text)).toEqual({ withPunct: 41, withoutPunct: 12 })
  })
})

describe('countWithoutPunct', () => {
  it('treats a CJK character next to a Latin run as separate units', () => {
    expect(countWithoutPunct('AB世C')).toBe(3)
  })

  it('does not count symbols or emoji as words', () => {
    expect(countWithoutPunct('★ → ✓ 😀')).toBe(0)
  })
})

describe('splitGraphemes', () => {
  it('joins a ZWJ sequence and a skin-tone modifier into one cluster', () => {
    expect(splitGraphemes('👨‍👩‍👧')).toHaveLength(1)
    expect(splitGraphemes('👍🏽')).toHaveLength(1)
  })

  it('keeps Latin letters and CJK characters as separate clusters', () => {
    expect(splitGraphemes('ab中')).toEqual(['a', 'b', '中'])
  })
})

describe('splitGraphemesFallback', () => {
  it('joins combining marks, skin tones and ZWJ sequences', () => {
    expect(splitGraphemesFallback('café')).toEqual(['c', 'a', 'f', 'é'])
    expect(splitGraphemesFallback('👍🏽x')).toEqual(['👍🏽', 'x'])
    expect(splitGraphemesFallback('👨‍👩‍👧')).toHaveLength(1)
  })

  it('returns an empty list for empty text', () => {
    expect(splitGraphemesFallback('')).toEqual([])
  })
})
