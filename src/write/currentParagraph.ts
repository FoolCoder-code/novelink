/** Half-open UTF-16 range `[start, end)` of one paragraph, without its newline. */
export interface ParagraphRange {
  start: number
  end: number
}

/**
 * The paragraph that holds the caret. Paragraphs are the lines of `text` split by `\n`. A caret on a
 * newline belongs to the line before it, so the caret after a newline starts the next paragraph.
 */
export function currentParagraphRange(text: string, caret: number): ParagraphRange {
  const at = Math.min(Math.max(caret, 0), text.length)
  const start = at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0
  const newline = text.indexOf('\n', at)
  return { start, end: newline < 0 ? text.length : newline }
}
