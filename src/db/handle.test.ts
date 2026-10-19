import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import {
  FORBIDDEN,
  graphemeCount,
  isInvisible,
  normalizeNfc,
  sanitize,
  validateHandle,
  validateKey,
} from './handle'

const FAMILY = '\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}'
const FLAG_TW = '\u{1F1F9}\u{1F1FC}'

describe('graphemeCount', () => {
  it('counts clusters as one', () => {
    expect(graphemeCount(FAMILY)).toBe(1)
    expect(graphemeCount(FLAG_TW)).toBe(1)
    expect(graphemeCount('é')).toBe(1)
    expect(graphemeCount('é')).toBe(1)
    expect(graphemeCount('❤️')).toBe(1)
  })
})

describe('normalizeNfc', () => {
  it('composes NFD input', () => {
    expect(normalizeNfc('é')).toBe('é')
  })
})

describe('validateHandle', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('reports the message in English alone when primary is English and secondary is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    expect(validateHandle('')).toBe('Handle is empty')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })

  it('accepts plain, CJK and cluster handles', () => {
    expect(validateHandle('Test')).toBeNull()
    expect(validateHandle('新條目')).toBeNull()
    expect(validateHandle(FAMILY)).toBeNull()
    expect(validateHandle(FLAG_TW)).toBeNull()
  })

  it('accepts NFC and rejects NFD of the same letter', () => {
    expect(validateHandle('é')).toBeNull()
    expect(validateHandle('é')).not.toBeNull()
    expect(validateKey('é')).not.toBeNull()
  })

  it('rejects empty and blank input', () => {
    expect(validateHandle('')).toContain('不可為空')
    expect(validateHandle('   ')).toContain('不可為空')
    expect(validateKey('')).toContain('不可為空')
  })

  it('rejects every forbidden character in handles and keys', () => {
    expect(FORBIDDEN).toHaveLength(38)
    for (const c of FORBIDDEN) {
      expect(validateHandle(`a${c}b`), `handle accepted ${c}`).not.toBeNull()
      expect(validateKey(`a${c}b`), `key accepted ${c}`).not.toBeNull()
    }
  })

  it('refuses mention brackets with a message that names them', () => {
    for (const c of ['{', '}', '｛', '｝']) {
      expect(validateHandle(`a${c}b`), `handle accepted ${c}`).toContain('{ } ｛ ｝')
      expect(sanitize(`a${c}b`, 40), `sanitize kept ${c}`).toBe('a-b')
    }
  })

  it('rejects whitespace and control characters', () => {
    for (const s of ['a\tb', 'a b', 'a　b', 'a b', 'a\u0007b', 'a\nb']) {
      expect(validateHandle(s), `accepted ${JSON.stringify(s)}`).not.toBeNull()
    }
  })

  it('rejects invisible characters such as a zero-width space', () => {
    expect(validateHandle('Te​st')).not.toBeNull()
    expect(validateKey('a﻿b')).not.toBeNull()
    expect(isInvisible('​')).toBe(true)
    expect(isInvisible('‍')).toBe(false)
  })

  it('keeps ZWJ, ZWNJ and variation selectors valid', () => {
    expect(validateHandle('a‍b')).toBeNull()
    expect(validateHandle('می‌خواهم')).toBeNull()
  })

  it('limits handles to 40 graphemes and keys to 20', () => {
    expect(validateHandle(FAMILY.repeat(40))).toBeNull()
    expect(validateHandle(FAMILY.repeat(41))).toContain('過長')
    expect(validateHandle('a'.repeat(41))).toContain('過長')
    expect(validateKey('k'.repeat(20))).toBeNull()
    expect(validateKey('k'.repeat(21))).toContain('過長')
  })
})

describe('sanitize', () => {
  it('replaces forbidden runs with one hyphen and trims hyphens', () => {
    expect(sanitize('--a---b--', 40)).toBe('a-b')
    expect(sanitize('林 默 @x', 40)).toBe('林-默-x')
    expect(sanitize('  @@@  ', 40)).toBe('')
  })

  it('drops invisible characters and composes NFD', () => {
    expect(sanitize('Te​st', 40)).toBe('Test')
    expect(sanitize('é', 40)).toBe('é')
  })

  it('truncates by grapheme and never splits a cluster', () => {
    expect(sanitize(`x${FAMILY}${FAMILY}`, 2)).toBe(`x${FAMILY}`)
    expect(sanitize('ab́c', 2)).toBe('ab́')
  })
})
