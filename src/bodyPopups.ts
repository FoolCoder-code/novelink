import { DOMWrapper } from '@vue/test-utils'

// For tests: popups open on the body, outside the component under test. A stale copy from an earlier mount may
// remain there, so the newest one counts.

/** The text of every tip that the controls inside `root` point at with aria-describedby. */
export function tipText(root: { element: Element }): string {
  const els = [root.element, ...root.element.querySelectorAll('[aria-describedby]')]
  const ids = els.flatMap((el) => (el.getAttribute?.('aria-describedby') ?? '').split(/\s+/).filter(Boolean))
  return ids.map((id) => [...document.querySelectorAll(`[id="${id}"]`)].at(-1)?.textContent?.trim() ?? '').join(' ')
}

/** The items of the newest open menu. */
export function menuItems(role = 'menuitemradio'): DOMWrapper<HTMLElement>[] {
  const menu = [...document.querySelectorAll<HTMLElement>('[role="menu"]')].at(-1)
  return menu ? new DOMWrapper(menu).findAll<HTMLElement>(`[role="${role}"]`) : []
}
