import { describe, expect, it } from 'vitest'
import { currentParagraphRange } from './currentParagraph'

describe('currentParagraphRange', () => {
  it('returns an empty range for empty text', () => {
    expect(currentParagraphRange('', 0)).toEqual({ start: 0, end: 0 })
  })

  it('returns the whole text when there is no newline', () => {
    expect(currentParagraphRange('abc', 1)).toEqual({ start: 0, end: 3 })
  })

  it('picks the paragraph that holds the caret in the middle', () => {
    const text = 'one\ntwo\nthree'
    expect(currentParagraphRange(text, 5)).toEqual({ start: 4, end: 7 })
  })

  it('keeps a caret at the start of the text in the first paragraph', () => {
    expect(currentParagraphRange('\nabc', 0)).toEqual({ start: 0, end: 0 })
  })

  it('keeps a caret just before a newline in the paragraph it ends', () => {
    expect(currentParagraphRange('one\ntwo', 3)).toEqual({ start: 0, end: 3 })
  })

  it('moves a caret just after a newline into the next paragraph', () => {
    expect(currentParagraphRange('one\ntwo', 4)).toEqual({ start: 4, end: 7 })
  })

  it('keeps the caret at the end of the text in the last paragraph', () => {
    expect(currentParagraphRange('one\ntwo', 7)).toEqual({ start: 4, end: 7 })
  })

  it('treats the empty line after a trailing newline as a paragraph', () => {
    expect(currentParagraphRange('one\n', 4)).toEqual({ start: 4, end: 4 })
  })

  it('clamps a caret outside the text', () => {
    expect(currentParagraphRange('one\ntwo', -3)).toEqual({ start: 0, end: 3 })
    expect(currentParagraphRange('one\ntwo', 99)).toEqual({ start: 4, end: 7 })
  })

  it('counts CJK characters as one unit each', () => {
    const text = '甲乙\n丙丁戊'
    expect(currentParagraphRange(text, 4)).toEqual({ start: 3, end: 6 })
    expect(currentParagraphRange(text, 1)).toEqual({ start: 0, end: 2 })
  })

  it('counts an emoji as the two UTF-16 units the textarea reports', () => {
    const text = '😀\nb'
    expect(text.length).toBe(4)
    expect(currentParagraphRange(text, 2)).toEqual({ start: 0, end: 2 })
    expect(currentParagraphRange(text, 4)).toEqual({ start: 3, end: 4 })
  })
})
