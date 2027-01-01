import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import type { MenuItem } from './menuModel'
import { isMenuKey, useContextMenu, useMenuPanel } from './useContextMenu'
import type { Box } from './placePopup'

function button(rect: Partial<DOMRect> = {}): HTMLButtonElement {
  const el = document.createElement('button')
  el.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 44, width: 100, height: 24, x: 10, y: 20, ...rect, toJSON: () => ({}) }) as DOMRect
  document.body.append(el)
  return el
}

function item(extra: Partial<MenuItem> = {}): MenuItem {
  return { id: 'rename', label: 'Rename', danger: false, run: () => undefined, ...extra }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('isMenuKey', () => {
  it('knows the context menu key and Shift+F10', () => {
    expect(isMenuKey(new KeyboardEvent('keydown', { key: 'ContextMenu' }))).toBe(true)
    expect(isMenuKey(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true }))).toBe(true)
    expect(isMenuKey(new KeyboardEvent('keydown', { key: 'F10' }))).toBe(false)
    expect(isMenuKey(new KeyboardEvent('keydown', { key: 'Enter' }))).toBe(false)
  })
})

describe('useContextMenu', () => {
  it('opens at the cursor for a pointer', () => {
    const menu = useContextMenu<string>()
    const row = button()
    const event = new MouseEvent('contextmenu', { clientX: 50, clientY: 60, cancelable: true })
    Object.defineProperty(event, 'currentTarget', { value: row })
    menu.onContext(event, 'a')
    expect(event.defaultPrevented).toBe(true)
    expect(menu.state.value).toEqual({ subject: 'a', anchor: { left: 50, top: 60, right: 50, bottom: 60 }, returnTo: row })
  })

  it('opens at the element when the keyboard reports no position', () => {
    const menu = useContextMenu<string>()
    const row = button()
    menu.show('a', row, { x: 0, y: 0 })
    expect(menu.state.value?.anchor).toEqual({ left: 10, top: 20, right: 110, bottom: 44 })
  })

  it('opens from the keyboard only on the menu keys', () => {
    const menu = useContextMenu<string>()
    const row = button()
    const other = new KeyboardEvent('keydown', { key: 'a', cancelable: true })
    expect(menu.onKey(other, 'a', row)).toBe(false)
    expect(menu.state.value).toBeNull()
    const f10 = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, cancelable: true })
    expect(menu.onKey(f10, 'a', row)).toBe(true)
    expect(f10.defaultPrevented).toBe(true)
    expect(menu.state.value?.anchor).toEqual({ left: 10, top: 20, right: 110, bottom: 44 })
  })

  it('keeps the open menu when the same element asks again', () => {
    const menu = useContextMenu<string>()
    const row = button()
    menu.show('a', row, { x: 5, y: 5 })
    menu.show('b', row, { x: 9, y: 9 })
    expect(menu.state.value?.subject).toBe('a')
  })

  it('toggles from a trigger and hands focus back when it closes that way', async () => {
    const menu = useContextMenu()
    const trigger = button()
    menu.toggle(undefined, trigger)
    expect(menu.state.value?.anchor).toEqual({ left: 10, top: 20, right: 110, bottom: 44 })
    expect(menu.state.value?.trigger).toBe(trigger)
    menu.toggle(undefined, trigger)
    expect(menu.state.value).toBeNull()
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('returns focus on dismiss only when asked', async () => {
    const menu = useContextMenu()
    const trigger = button()
    menu.show(undefined, trigger)
    menu.dismiss(false)
    await nextTick()
    expect(document.activeElement).not.toBe(trigger)
    menu.show(undefined, trigger)
    menu.dismiss(true)
    await nextTick()
    expect(document.activeElement).toBe(trigger)
  })

  it('hands focus back at once for a Tab, so the Tab moves on from that element', () => {
    const menu = useContextMenu()
    const trigger = button()
    menu.show(undefined, trigger)
    menu.dismiss('tab')
    expect(menu.state.value).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes, runs the item and returns focus on select', async () => {
    const menu = useContextMenu()
    const trigger = button()
    const run = vi.fn()
    menu.show(undefined, trigger)
    await menu.select(item({ run }))
    expect(run).toHaveBeenCalledOnce()
    expect(menu.state.value).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('leaves focus where the item put it for the items named', async () => {
    const menu = useContextMenu({ keepFocusAfter: ['rename'] })
    const trigger = button()
    const input = document.createElement('input')
    document.body.append(input)
    menu.show(undefined, trigger)
    await menu.select(item({ run: () => input.focus() }))
    expect(document.activeElement).toBe(input)
  })
})

describe('useMenuPanel', () => {
  let wrapper: VueWrapper | null = null
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.restoreAllMocks()
  })

  function mountPanel(options: { anchor?: Box; items?: { disabled?: boolean; checked?: boolean }[]; trigger?: HTMLElement; size?: [number, number] } = {}) {
    const anchor = ref<Box | undefined>(options.anchor ?? { left: 100, top: 100, right: 100, bottom: 100 })
    const onDismiss = vi.fn()
    const [width, height] = options.size ?? [160, 80]
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height)
    const Host = defineComponent({
      setup() {
        const panel = ref<HTMLElement>()
        const { left, top, onKeydown } = useMenuPanel(panel, {
          anchor: () => anchor.value,
          trigger: () => options.trigger,
          onDismiss,
          initial: options.items?.some((i) => i.checked) ? (els) => els.find((el) => el.getAttribute('aria-checked') === 'true') : undefined,
        })
        return () =>
          anchor.value &&
          h('div', { ref: panel, role: 'menu', style: { left: `${left.value}px`, top: `${top.value}px` }, onKeydown }, (options.items ?? [{}, {}, {}]).map((i, n) =>
            h('button', { role: 'menuitem', tabindex: -1, 'aria-disabled': i.disabled ? 'true' : undefined, 'aria-checked': i.checked ? 'true' : undefined }, `item ${n}`),
          ))
      },
    })
    wrapper = mount(Host, { attachTo: document.body })
    return { anchor, onDismiss }
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  const panelEl = () => document.querySelector<HTMLElement>('[role="menu"]')!
  const itemEls = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const press = (k: string, init: KeyboardEventInit = {}) =>
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))

  it('opens below the anchor and above it near the bottom of the window', async () => {
    window.innerWidth = 800
    window.innerHeight = 600
    const { anchor } = mountPanel()
    await flushPromises()
    expect([panelEl().style.left, panelEl().style.top]).toEqual(['100px', '100px'])
    anchor.value = undefined
    await flushPromises()
    anchor.value = { left: 100, top: 580, right: 100, bottom: 580 }
    await flushPromises()
    expect(panelEl().style.top).toBe('500px')
  })

  it('takes focus again when it moves to another anchor while open', async () => {
    const { anchor } = mountPanel()
    await flushPromises()
    const other = button()
    other.focus()
    anchor.value = { left: 300, top: 300, right: 300, bottom: 300 }
    await flushPromises()
    expect(document.activeElement).toBe(itemEls()[0])
    expect(panelEl().style.left).toBe('300px')
  })

  it('focuses the first item that can run', async () => {
    mountPanel({ items: [{ disabled: true }, {}, {}] })
    await flushPromises()
    expect(document.activeElement).toBe(itemEls()[1])
  })

  it('focuses the first item when none can run', async () => {
    mountPanel({ items: [{ disabled: true }, { disabled: true }] })
    await flushPromises()
    expect(document.activeElement).toBe(itemEls()[0])
  })

  it('lets the caller pick the first focus', async () => {
    mountPanel({ items: [{}, { checked: true }] })
    await flushPromises()
    expect(document.activeElement).toBe(itemEls()[1])
  })

  it('moves through every item with the arrows, disabled ones too, and wraps', async () => {
    mountPanel({ items: [{}, { disabled: true }, {}] })
    await flushPromises()
    press('ArrowDown')
    expect(document.activeElement).toBe(itemEls()[1])
    press('End')
    expect(document.activeElement).toBe(itemEls()[2])
    press('ArrowDown')
    expect(document.activeElement).toBe(itemEls()[0])
    press('ArrowUp')
    expect(document.activeElement).toBe(itemEls()[2])
    press('Home')
    expect(document.activeElement).toBe(itemEls()[0])
  })

  it('closes with focus return on Escape and as a Tab on Tab', async () => {
    const { onDismiss } = mountPanel()
    await flushPromises()
    press('Escape')
    expect(onDismiss).toHaveBeenLastCalledWith(true)
    press('Tab')
    expect(onDismiss).toHaveBeenLastCalledWith('tab')
  })

  it('closes on a press outside, but not on the panel or its trigger', async () => {
    const trigger = button()
    const { onDismiss } = mountPanel({ trigger })
    await flushPromises()
    itemEls()[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    trigger.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(onDismiss).not.toHaveBeenCalled()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(onDismiss).toHaveBeenCalledWith(false)
  })

  it('closes without moving focus on a scroll outside it, as its anchor has moved away, but not on its own scroll', async () => {
    const { onDismiss } = mountPanel()
    await flushPromises()
    await nextFrame()
    panelEl().dispatchEvent(new Event('scroll'))
    expect(onDismiss).not.toHaveBeenCalled()
    const pane = document.createElement('div')
    document.body.append(pane)
    pane.dispatchEvent(new Event('scroll'))
    expect(onDismiss).toHaveBeenCalledWith(false)
  })

  it('ignores a scroll reported in the frame it opened in, which happened before it opened', async () => {
    const { onDismiss } = mountPanel()
    await flushPromises()
    document.dispatchEvent(new Event('scroll'))
    expect(onDismiss).not.toHaveBeenCalled()
    await nextFrame()
    document.dispatchEvent(new Event('scroll'))
    expect(onDismiss).toHaveBeenCalledWith(false)
  })

  it('follows its trigger on a scroll instead of closing, when it follows the trigger', async () => {
    window.innerWidth = 800
    window.innerHeight = 600
    const trigger = button({ left: 300, right: 340, top: 20, bottom: 44 })
    const onDismiss = vi.fn()
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50)
    const Host = defineComponent({
      setup() {
        const panel = ref<HTMLElement>()
        const { top } = useMenuPanel(panel, { anchor: () => ({ left: 300, top: 20, right: 340, bottom: 44 }), trigger: () => trigger, onDismiss, form: true, follow: () => null })
        return () => h('div', { ref: panel, role: 'group', style: { top: `${top.value}px` } }, [h('input')])
      },
    })
    wrapper = mount(Host, { attachTo: document.body })
    await flushPromises()
    expect(document.querySelector<HTMLElement>('[role="group"]')!.style.top).toBe('44px')
    trigger.getBoundingClientRect = () => ({ left: 300, right: 340, top: 120, bottom: 144 }) as DOMRect
    await nextFrame()
    document.dispatchEvent(new Event('scroll'))
    await flushPromises()
    expect(document.querySelector<HTMLElement>('[role="group"]')!.style.top).toBe('144px')
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('moves between the controls of a form panel with Tab and hands a Tab past either end back to the trigger', async () => {
    const trigger = button()
    const anchor = ref<Box | undefined>({ left: 10, top: 10, right: 10, bottom: 10 })
    const onDismiss = vi.fn()
    const Host = defineComponent({
      setup() {
        const panel = ref<HTMLElement>()
        const { onKeydown } = useMenuPanel(panel, { anchor: () => anchor.value, trigger: () => trigger, onDismiss, form: true })
        return () => h('div', { ref: panel, role: 'group', onKeydown }, [h('input', { id: 'a' }), h('button', { id: 'b' }, 'b')])
      },
    })
    wrapper = mount(Host, { attachTo: document.body })
    await flushPromises()
    const [a, b] = [document.getElementById('a')!, document.getElementById('b')!]
    expect(document.activeElement).toBe(a)
    press('ArrowDown')
    expect(document.activeElement).toBe(a)
    const inside = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    a.dispatchEvent(inside)
    expect(inside.defaultPrevented).toBe(false)
    expect(onDismiss).not.toHaveBeenCalled()
    b.focus()
    press('Tab')
    expect(onDismiss).toHaveBeenLastCalledWith('tab')
    a.focus()
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    a.dispatchEvent(back)
    expect(back.defaultPrevented).toBe(true)
    expect(onDismiss).toHaveBeenLastCalledWith('tab')
  })

  it('follows its trigger when a followed element changes size', async () => {
    let resized: () => void = () => undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      disconnect() {}
    })
    window.innerWidth = 800
    window.innerHeight = 600
    const trigger = button({ left: 300, right: 340, top: 20, bottom: 44 })
    const anchor = ref<Box | undefined>({ left: 300, top: 20, right: 340, bottom: 44 })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50)
    const Host = defineComponent({
      setup() {
        const panel = ref<HTMLElement>()
        const { left } = useMenuPanel(panel, { anchor: () => anchor.value, trigger: () => trigger, onDismiss: () => undefined, follow: () => document.body })
        return () => h('div', { ref: panel, role: 'menu', style: { left: `${left.value}px` } })
      },
    })
    wrapper = mount(Host, { attachTo: document.body })
    await flushPromises()
    expect(panelEl().style.left).toBe('300px')
    trigger.getBoundingClientRect = () => ({ left: 200, right: 240, top: 20, bottom: 44 }) as DOMRect
    resized()
    await flushPromises()
    expect(panelEl().style.left).toBe('200px')
    vi.unstubAllGlobals()
  })

  it('hides the overlay scrollbar of the box under it while open', async () => {
    const list = document.createElement('div')
    list.style.overflowY = 'auto'
    Object.defineProperty(list, 'scrollHeight', { value: 500 })
    Object.defineProperty(list, 'clientHeight', { value: 200 })
    Object.defineProperty(list, 'offsetWidth', { value: 300 })
    Object.defineProperty(list, 'clientWidth', { value: 300 })
    document.body.append(list)
    // The list lies only under the spot the panel is placed at, by its anchor.
    vi.spyOn(document, 'elementsFromPoint').mockImplementation((x, y) => (x >= 400 && x <= 560 && y >= 300 && y <= 380 ? [list] : []))
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = parseFloat(this.style.left) || 0, top = parseFloat(this.style.top) || 0
      return { left, top, right: left + 160, bottom: top + 80, width: 160, height: 80, x: left, y: top, toJSON: () => ({}) } as DOMRect
    })
    const { anchor } = mountPanel({ anchor: { left: 400, top: 300, right: 400, bottom: 300 } })
    await flushPromises()
    expect(list.style.scrollbarWidth).toBe('none')
    anchor.value = undefined
    await flushPromises()
    expect(list.style.scrollbarWidth).toBe('')
  })

  it('stops listening once closed', async () => {
    const { anchor, onDismiss } = mountPanel()
    await flushPromises()
    anchor.value = undefined
    await flushPromises()
    await nextFrame()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    document.dispatchEvent(new Event('scroll'))
    expect(onDismiss).not.toHaveBeenCalled()
  })
})
