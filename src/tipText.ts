/**
 * For tests: the text of every tip that the controls inside `root` point at with aria-describedby. Tips live on the
 * body, outside the component. A stale copy from an earlier mount may share an id, so the newest one counts.
 */
export function tipText(root: { element: Element }): string {
  const els = [root.element, ...root.element.querySelectorAll('[aria-describedby]')]
  const ids = els.flatMap((el) => (el.getAttribute?.('aria-describedby') ?? '').split(/\s+/).filter(Boolean))
  return ids.map((id) => [...document.querySelectorAll(`[id="${id}"]`)].at(-1)?.textContent?.trim() ?? '').join(' ')
}
