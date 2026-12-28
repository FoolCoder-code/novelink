/**
 * Whether a textarea indents every line after a line break with `text-indent: … each-line`. Chromium 156 accepts the
 * value and indents only the first line, so the mirror layer, which does honor it, would drift from the typed text.
 * Measured once: a long second line is wider when the textarea indents it.
 */
let cached: boolean | undefined

export function textareaIndentsEachLine(): boolean {
  if (cached !== undefined) return cached
  if (typeof CSS === 'undefined' || !CSS.supports('text-indent', '1em each-line')) return (cached = false)
  const probe = document.createElement('textarea')
  probe.setAttribute('aria-hidden', 'true')
  probe.tabIndex = -1
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:50px;height:50px;padding:0;border:0;white-space:pre;overflow:scroll;font:16px monospace'
  probe.value = `\n${'x'.repeat(40)}`
  document.body.appendChild(probe)
  const plain = probe.scrollWidth
  probe.style.textIndent = '100px each-line'
  const indented = probe.scrollWidth
  probe.remove()
  return (cached = indented > plain)
}
