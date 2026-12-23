/**
 * Keeps typed braces in pairs, so `{{` ends like the other ways to start a mention: inside `{{…}}`.
 * Takes the text after an edit and answers with the corrected text, or null when nothing needs correcting.
 */
export function pairBraces(text: string, caret: number, inputType: string): { text: string; caret: number } | null {
  const before = text.slice(0, caret)
  const after = text.slice(caret)
  if (inputType === 'deleteContentBackward') {
    // Half of an empty pair is gone: the closing half goes too.
    return /(?:^|[^{｛])[{｛]$/.test(before) && /^(?:\}\}|｝｝)/.test(after) ? { text: before + after.slice(2), caret } : null
  }
  if (!inputType.startsWith('insert') || inputType === 'insertFromPaste' || inputType === 'insertFromDrop') return null
  const opened = /(?:^|[^{])\{\{$/.test(before) ? '}}' : /(?:^|[^｛])｛｛$/.test(before) ? '｝｝' : null
  if (opened) return /^[^{}｛｝\n]*(?:\}\}|｝｝)/.test(after) ? null : { text: before + opened + after, caret }
  // Typing the closing pair by hand steps over the one already there.
  const closing = /(?:\{\{|｛｛)[^{}｛｝]*([}｝]{1,2})$/.exec(before)
  const rest = /^[}｝]*/.exec(after)![0].length
  return closing && closing[1]!.length + rest === 3 ? { text: before + after.slice(1), caret } : null
}
