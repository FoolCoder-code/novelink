import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MenuItem, MenuRow } from '@/composables/menuModel'
import ContextMenu from './ContextMenu.vue'

function item(id: MenuItem['id'], label: string, extra: Partial<MenuItem> = {}): MenuItem {
  return { id, label, danger: id === 'delete', run: () => undefined, ...extra }
}

const rows: MenuRow[] = [
  item('copyHandle', '複製代號'),
  item('switchView', '切換到群組 View', { disabledReason: '沒有附加群組' }),
  item('delete', '刪除', { disabledReason: '群組條目不能在專案中刪除' }),
]

let wrapper: VueWrapper | null = null

function open({ x = 100, y = 120, ...props }: Partial<{ x: number; y: number; rows: MenuRow[] }> = {}) {
  wrapper = mount(ContextMenu, {
    props: { anchor: { left: x, top: y, right: x, bottom: y }, rows, label: '條目選單', ...props },
    attachTo: document.body,
  })
  return wrapper
}

function menu(): HTMLElement {
  return document.body.querySelector<HTMLElement>('[role="menu"]')!
}

function menuItems(): HTMLButtonElement[] {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
}

function labelOf(el: HTMLElement): string {
  return el.querySelector('.ecm__label')?.textContent?.trim() ?? ''
}

function tipOf(el: HTMLElement): HTMLElement {
  const id = el.getAttribute('aria-describedby')!
  return document.getElementById(id)!
}

function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('ContextMenu rendering', () => {
  it('teleports a menu with one menuitem per row and the accessible name', async () => {
    open()
    await flushPromises()
    expect(menu().getAttribute('aria-label')).toBe('條目選單')
    expect(menuItems().map(labelOf)).toEqual(['複製代號', '切換到群組 View', '刪除'])
  })

  it('marks danger items', async () => {
    open({ rows: [item('delete', '刪除', { danger: true }), item('copyHandle', '複製代號')] })
    await flushPromises()
    expect(menuItems()[0].classList.contains('ecm__item--danger')).toBe(true)
    expect(menuItems()[1].classList.contains('ecm__item--danger')).toBe(false)
  })

  it('places the menu at the cursor when it fits', async () => {
    open({ x: 100, y: 120 })
    await flushPromises()
    expect(menu().style.left).toBe('100px')
    expect(menu().style.top).toBe('120px')
  })

  it('opens to the left of and above a cursor near the bottom-right corner', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 120 })
    window.innerWidth = 800
    window.innerHeight = 600
    try {
      open({ x: 790, y: 590 })
      await flushPromises()
      expect(menu().style.left).toBe(`${790 - 200}px`)
      expect(menu().style.top).toBe(`${590 - 120}px`)
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight
    }
  })
})

describe('ContextMenu focus and keys', () => {
  it('focuses the first item on open', async () => {
    open()
    await flushPromises()
    expect(document.activeElement).toBe(menuItems()[0])
  })

  it('focuses the first item that can run when the first cannot', async () => {
    open({ rows: [item('widthAuto', '調回自動寬度', { disabledReason: '已是自動寬度' }), item('widthFit', '調至最適寬度')] })
    await flushPromises()
    expect(labelOf(document.activeElement as HTMLElement)).toBe('調至最適寬度')
  })

  it('moves with ArrowDown and ArrowUp, wrapping at both ends', async () => {
    open()
    await flushPromises()
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[1])
    key(menu(), 'ArrowUp')
    key(menu(), 'ArrowUp')
    expect(document.activeElement).toBe(menuItems()[2])
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[0])
  })

  it('jumps with Home and End', async () => {
    open()
    await flushPromises()
    key(menu(), 'End')
    expect(document.activeElement).toBe(menuItems()[2])
    key(menu(), 'Home')
    expect(document.activeElement).toBe(menuItems()[0])
  })

  it('selects the focused enabled item on Enter and Space', async () => {
    const w = open()
    await flushPromises()
    key(menuItems()[0], 'Enter')
    key(menuItems()[0], ' ')
    expect(w.emitted('select')?.map((args) => (args[0] as MenuItem).id)).toEqual(['copyHandle', 'copyHandle'])
  })

  it('selects an enabled item on click', async () => {
    const w = open()
    await flushPromises()
    menuItems()[0].click()
    expect(w.emitted('select')).toHaveLength(1)
  })

  it('dismisses with focus return on Escape', async () => {
    const w = open()
    await flushPromises()
    key(menu(), 'Escape')
    expect(w.emitted('dismiss')).toEqual([[true]])
  })

  it('dismisses on Tab so the Tab goes on from where the menu opened', async () => {
    const w = open()
    await flushPromises()
    key(menu(), 'Tab')
    expect(w.emitted('dismiss')).toEqual([['tab']])
  })

  it('dismisses without focus return on a pointer press outside', async () => {
    const w = open()
    await flushPromises()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(w.emitted('dismiss')).toEqual([[false]])
  })

  it('ignores a pointer press inside the menu', async () => {
    const w = open()
    await flushPromises()
    menuItems()[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(w.emitted('dismiss')).toBeUndefined()
  })

  it('stops listening for outside presses after unmount', async () => {
    const w = open()
    await flushPromises()
    w.unmount()
    wrapper = null
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(w.emitted('dismiss')).toBeUndefined()
  })
})

describe('ContextMenu disabled items', () => {
  it('keeps a disabled item in the menu, marked with aria-disabled and not the disabled attribute', async () => {
    open()
    await flushPromises()
    const [, switchView, remove] = menuItems()
    expect(switchView.getAttribute('aria-disabled')).toBe('true')
    expect(switchView.hasAttribute('disabled')).toBe(false)
    expect(remove.getAttribute('aria-disabled')).toBe('true')
    expect(menuItems()[0].hasAttribute('aria-disabled')).toBe(false)
  })

  it('does not emit select on click, Enter or Space', async () => {
    const w = open()
    await flushPromises()
    const [, switchView] = menuItems()
    switchView.click()
    key(switchView, 'Enter')
    key(switchView, ' ')
    expect(w.emitted('select')).toBeUndefined()
  })

  it('can take focus, so the reason is reachable by keyboard', async () => {
    open()
    await flushPromises()
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[1])
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[2])
  })

  it('links the reason to the item with aria-describedby', async () => {
    open()
    await flushPromises()
    expect(tipOf(menuItems()[2]).textContent).toBe('群組條目不能在專案中刪除')
    expect(tipOf(menuItems()[1]).textContent).toBe('沒有附加群組')
    expect(menuItems()[0].hasAttribute('aria-describedby')).toBe(false)
  })

  it('shows the reason while the item is focused and hides it when focus leaves', async () => {
    open()
    await flushPromises()
    const tip = tipOf(menuItems()[1])
    expect(tip.style.display).toBe('none')
    key(menu(), 'ArrowDown')
    await flushPromises()
    expect(tip.style.display).not.toBe('none')
    key(menu(), 'ArrowDown')
    await flushPromises()
    expect(tip.style.display).toBe('none')
  })

  it('shows the reason under the pointer', async () => {
    open()
    await flushPromises()
    const [, , remove] = menuItems()
    const tip = tipOf(remove)
    remove.dispatchEvent(new PointerEvent('pointerenter'))
    await flushPromises()
    expect(tip.style.display).not.toBe('none')
    remove.dispatchEvent(new PointerEvent('pointerleave'))
    await flushPromises()
    expect(tip.style.display).toBe('none')
  })

  it('puts the reason on the left when the right of the window has no room', async () => {
    window.innerWidth = 800
    open()
    await flushPromises()
    const disabled = menuItems()[1]!
    disabled.getBoundingClientRect = () => ({ right: 700 }) as DOMRect
    disabled.dispatchEvent(new Event('pointerenter'))
    await flushPromises()
    expect(tipOf(disabled).classList.contains('ecm__tip--start')).toBe(true)
  })

  it('keeps the reason out of the accessible name', async () => {
    open()
    await flushPromises()
    expect(menuItems()[2].getAttribute('aria-hidden')).toBeNull()
    expect(tipOf(menuItems()[2]).getAttribute('aria-hidden')).toBe('true')
  })
})

describe('ContextMenu dividers', () => {
  const grouped: MenuRow[] = [
    item('copyHandle', '複製代號'),
    { id: 'sep:navigate', separator: true },
    item('switchView', '切換到群組 View'),
    { id: 'sep:danger', separator: true },
    item('delete', '刪除', { danger: true }),
  ]

  it('renders a separator element between groups and not as a menuitem', async () => {
    open({ rows: grouped })
    await flushPromises()
    expect(document.body.querySelectorAll('[role="separator"]')).toHaveLength(2)
    expect(menuItems().map((el) => el.dataset.id)).toEqual(['copyHandle', 'switchView', 'delete'])
  })

  it('skips separators with arrow keys and wraps across them', async () => {
    open({ rows: grouped })
    await flushPromises()
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[1])
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[2])
    key(menu(), 'ArrowDown')
    expect(document.activeElement).toBe(menuItems()[0])
    key(menu(), 'ArrowUp')
    expect(document.activeElement).toBe(menuItems()[2])
  })

  it('keeps the danger item focusable and last', async () => {
    const w = open({ rows: grouped })
    await flushPromises()
    key(menu(), 'End')
    expect(document.activeElement).toBe(menuItems()[2])
    expect(menuItems()[2].classList).toContain('ecm__item--danger')
    menuItems()[2].click()
    expect(w.emitted('select')?.[0][0]).toMatchObject({ id: 'delete' })
  })
})
