import { afterEach, describe, expect, it, vi } from 'vitest'
import { textareaIndentsEachLine } from './textareaIndent'

/** jsdom has no layout: give a textarea the scroll width a web view would, from its text-indent. */
function layout(indentsLaterLines: boolean) {
  vi.spyOn(HTMLTextAreaElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
    return indentsLaterLines && this.style.textIndent.includes('each-line') ? 484 : 384
  })
}

afterEach(() => vi.restoreAllMocks())

describe('textareaIndentsEachLine', () => {
  it('is true where a textarea indents the lines after a line break', () => {
    layout(true)
    expect(textareaIndentsEachLine()).toBe(true)
  })

  it('is false where a textarea indents only its first line, as in Chromium', () => {
    layout(false)
    expect(textareaIndentsEachLine()).toBe(false)
  })

  it('leaves no probe in the page', () => {
    layout(true)
    textareaIndentsEachLine()
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })
})
