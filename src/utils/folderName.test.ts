import { describe, expect, it } from 'vitest'
import { folderName } from './folderName'

describe('folderName', () => {
  it('replaces illegal file name characters with dashes', () => {
    expect(folderName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j')
  })

  it('replaces control characters', () => {
    expect(folderName('a\tb')).toBe('a-b')
  })

  it('trims and collapses repeated spaces and dashes', () => {
    expect(folderName('  我的    小說  ')).toBe('我的 小說')
    expect(folderName('a--b')).toBe('a-b')
  })

  it('strips leading and trailing dots, spaces and dashes', () => {
    expect(folderName('..name..')).toBe('name')
    expect(folderName(' - x - ')).toBe('x')
    expect(folderName('a.b.c')).toBe('a.b.c')
  })

  it('returns an empty string when nothing is left', () => {
    expect(folderName('///')).toBe('')
    expect(folderName('.')).toBe('')
    expect(folderName('   ')).toBe('')
  })

  it('preserves CJK names', () => {
    expect(folderName('灰港之夜')).toBe('灰港之夜')
  })
})
