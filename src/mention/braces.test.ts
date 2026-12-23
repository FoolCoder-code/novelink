import { describe, expect, it } from 'vitest'
import { pairBraces } from './braces'

/** `|` marks the caret. */
function typed(marked: string, inputType = 'insertText'): string | null {
  const caret = marked.indexOf('|')
  const out = pairBraces(marked.slice(0, caret) + marked.slice(caret + 1), caret, inputType)
  return out && `${out.text.slice(0, out.caret)}|${out.text.slice(out.caret)}`
}

describe('pairBraces', () => {
  it('closes an opener, half or full width, with the caret inside', () => {
    expect(typed('見{{|，後')).toBe('見{{|}}，後')
    expect(typed('｛｛|')).toBe('｛｛|｝｝')
    expect(typed('見{{|', 'insertCompositionText')).toBe('見{{|}}')
  })

  it('leaves one brace, three braces, and an opener that is closed on its line', () => {
    expect(typed('{|')).toBeNull()
    expect(typed('{{{|')).toBeNull()
    expect(typed('{{|林默}} 後')).toBeNull()
  })

  it('closes an opener in front of another mention or of a closed line below', () => {
    expect(typed('{{|{{ann}}')).toBe('{{|}}{{ann}}')
    expect(typed('{{|\n林默}}')).toBe('{{|}}\n林默}}')
  })

  it('steps over the closing pair typed by hand', () => {
    expect(typed('{{林默}|}}後')).toBe('{{林默}|}後')
    expect(typed('{{林默}}|}後')).toBe('{{林默}}|後')
    expect(typed('{{林默}}|後')).toBeNull()
  })

  it('takes the closing half of an empty pair away with the opening one', () => {
    expect(typed('見{|}}後', 'deleteContentBackward')).toBe('見{|後')
    expect(typed('見{|林默}}', 'deleteContentBackward')).toBeNull()
  })

  it('does not touch what is pasted, undone or deleted elsewhere', () => {
    for (const type of ['insertFromPaste', 'insertFromDrop', 'historyUndo', 'deleteContentForward', '']) expect(typed('{{|', type)).toBeNull()
  })
})
