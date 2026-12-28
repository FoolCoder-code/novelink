import { afterEach, describe, expect, it, vi } from 'vitest'

/** The answer is kept for the session, so each case loads a fresh copy. */
async function textareaIndentsEachLine() {
  vi.resetModules()
  return (await import('./textareaIndent')).textareaIndentsEachLine()
}

/** jsdom has no layout: give a textarea the scroll width a web view would, from its text-indent. */
function layout(indentsLaterLines: boolean) {
  vi.spyOn(HTMLTextAreaElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
    return indentsLaterLines && this.style.textIndent.includes('each-line') ? 484 : 384
  })
}

afterEach(() => vi.restoreAllMocks())

describe('textareaIndentsEachLine', () => {
  it('is true where a textarea indents the lines after a line break', async () => {
    layout(true)
    expect(await textareaIndentsEachLine()).toBe(true)
  })

  it('is false where a textarea indents only its first line, as in Chromium', async () => {
    layout(false)
    expect(await textareaIndentsEachLine()).toBe(false)
  })

  it('leaves no probe in the page', async () => {
    layout(true)
    await textareaIndentsEachLine()
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })
})
