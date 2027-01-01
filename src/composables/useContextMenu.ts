import { nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { MenuId, MenuItem } from './menuModel'
import { hideOverlayScrollbarsUnder } from './overlayScrollbars'
import { placePopup, windowBox, type Box } from './placePopup'

/** The keys that open a context menu from the keyboard. */
export function isMenuKey(event: KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
}

/** true: focus goes back to the opener; false: it stays where the user put it; 'tab': see dismiss. */
export type DismissFocus = boolean | 'tab'

export interface OpenContextMenu<T> {
  subject: T
  anchor: Box
  /** Gets focus back when the menu closes. */
  returnTo: HTMLElement
  /** Set when a button opened the menu: it toggles the menu, so a press on it is not outside. */
  trigger?: HTMLElement
}

function boxOf(el: HTMLElement): Box {
  const { left, top, right, bottom } = el.getBoundingClientRect()
  return { left, top, right, bottom }
}

/**
 * The open state of one menu. A pointer opens it at the cursor; the keyboard, which reports (0, 0), and a trigger
 * button open it at the element. Closing hands focus back to that element.
 */
export function useContextMenu<T = void>(options: { keepFocusAfter?: MenuId[] } = {}) {
  const state = shallowRef<OpenContextMenu<T> | null>(null)

  function show(subject: T, returnTo: HTMLElement, at?: { x: number; y: number }) {
    if (state.value?.returnTo === returnTo) return
    const anchor = at && (at.x || at.y) ? { left: at.x, top: at.y, right: at.x, bottom: at.y } : boxOf(returnTo)
    state.value = { subject, anchor, returnTo }
  }

  function onContext(event: MouseEvent, subject: T, returnTo = event.currentTarget as HTMLElement) {
    event.preventDefault()
    show(subject, returnTo, { x: event.clientX, y: event.clientY })
  }

  function onKey(event: KeyboardEvent, subject: T, returnTo = event.currentTarget as HTMLElement): boolean {
    if (!isMenuKey(event)) return false
    event.preventDefault()
    show(subject, returnTo)
    return true
  }

  /** 'tab' hands focus back at once, before the Tab moves it: the menu sits at the end of the body, the opener does not. */
  function dismiss(returnFocus: DismissFocus) {
    const was = state.value
    state.value = null
    if (!was || !returnFocus) return
    if (returnFocus === 'tab') was.returnTo.focus()
    else void nextTick(() => was.returnTo.isConnected && was.returnTo.focus())
  }

  function toggle(subject: T, trigger: HTMLElement) {
    if (state.value?.returnTo === trigger) return dismiss(true)
    state.value = { subject, anchor: boxOf(trigger), returnTo: trigger, trigger }
  }

  async function select(item: MenuItem) {
    const was = state.value
    state.value = null
    if (!was) return
    await item.run()
    if (!options.keepFocusAfter?.includes(item.id) && was.returnTo.isConnected) was.returnTo.focus()
  }

  return { state, show, onContext, onKey, toggle, dismiss, select }
}

export interface MenuPanelOptions {
  /** Where the panel opens; undefined while it is closed. */
  anchor: () => Box | undefined
  /** A press on it does not count as outside: the trigger toggles the panel itself. */
  trigger?: () => HTMLElement | undefined
  onDismiss: (returnFocus: DismissFocus) => void
  /** The item focused on open. By default the first that can run, else the first. */
  initial?: (items: HTMLElement[]) => HTMLElement | undefined
  /**
   * A panel of form controls: the arrows and Tab belong to the controls, the first control takes focus, and a Tab
   * past either end closes the panel and goes on from the trigger.
   */
  form?: boolean
  gap?: number
  /** 'end' lines the panel up with the anchor's right edge, for a trigger at the end of its row. */
  align?: 'start' | 'end'
  /** An element whose size change moves the trigger: the panel then re-reads the trigger's box and follows it. */
  follow?: () => Element | null | undefined
}

const ITEMS = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
const CONTROLS = 'input:not(:disabled), button:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

/** What every menu panel does: sits beside its anchor inside the window, takes focus, moves with the arrows and closes. */
export function useMenuPanel(panel: Ref<HTMLElement | undefined>, options: MenuPanelOptions) {
  const left = ref(0)
  const top = ref(0)
  let resize: ResizeObserver | null = null
  let listenFrame = 0
  let giveScrollbarsBack: (() => void) | null = null
  let runs = 0

  const items = () => Array.from(panel.value?.querySelectorAll<HTMLElement>(options.form ? CONTROLS : ITEMS) ?? [])

  function place() {
    const el = panel.value
    const trigger = options.follow && options.anchor() ? options.trigger?.() : undefined
    const anchor = trigger ? boxOf(trigger) : options.anchor()
    if (!el || !anchor) return
    const at = placePopup(anchor, { width: el.offsetWidth, height: el.offsetHeight }, windowBox(), options.gap ?? 0, 4, options.align)
    left.value = at.left
    top.value = at.top
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      options.onDismiss(true)
      return
    }
    const list = items()
    if (event.key === 'Tab') {
      if (!options.form) return options.onDismiss('tab')
      const at = document.activeElement
      if (event.shiftKey ? at === list[0] : at === list[list.length - 1]) {
        // Backwards, the trigger itself is the next stop; forwards, the Tab goes on from it.
        if (event.shiftKey) event.preventDefault()
        options.onDismiss('tab')
      }
      return
    }
    if (options.form) return
    const index = list.indexOf(document.activeElement as HTMLElement)
    const count = list.length
    const targets: Record<string, number> = { ArrowDown: (index + 1) % count, ArrowUp: (index - 1 + count) % count, Home: 0, End: count - 1 }
    const next = targets[event.key]
    if (next === undefined || count === 0) return
    event.preventDefault()
    list[next]?.focus()
  }

  function onPointerDown(event: Event) {
    const target = event.target as Node
    if (panel.value?.contains(target) || options.trigger?.()?.contains(target)) return
    options.onDismiss(false)
  }

  // The panel is fixed on the body, so a scroll leaves it behind: it follows a trigger it tracks, otherwise it closes.
  function onScroll(event: Event) {
    if (panel.value?.contains(event.target as Node)) return
    if (options.follow) place()
    else options.onDismiss(false)
  }

  function stop() {
    runs++
    giveScrollbarsBack?.()
    giveScrollbarsBack = null
    cancelAnimationFrame(listenFrame)
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', place)
    resize?.disconnect()
    resize = null
  }

  // A new anchor while open, such as another trigger's menu, places the panel and takes focus again.
  watch(
    () => options.anchor(),
    async (anchor, before) => {
      if (!anchor) return stop()
      const run = ++runs
      if (!before) {
        document.addEventListener('pointerdown', onPointerDown)
        window.addEventListener('resize', place)
        // Scroll events arrive at the next frame, so a scroll from before opening, such as a focus bringing the
        // trigger into view, is reported after it: listen from the frame after that one.
        listenFrame = requestAnimationFrame(() => document.addEventListener('scroll', onScroll, { capture: true, passive: true }))
      }
      await nextTick()
      place()
      const followed = options.follow?.()
      if (!resize && followed && typeof ResizeObserver !== 'undefined') {
        resize = new ResizeObserver(place)
        resize.observe(followed)
      }
      const list = items()
      const first = options.initial?.(list) ?? list.find((el) => el.getAttribute('aria-disabled') !== 'true') ?? list[0]
      first?.focus()
      // The panel moves to its place at the next render: look under it there, unless it closed or moved since.
      await nextTick()
      if (run !== runs || !panel.value) return
      giveScrollbarsBack?.()
      giveScrollbarsBack = hideOverlayScrollbarsUnder(panel.value)
    },
    { immediate: true },
  )

  onBeforeUnmount(stop)

  return { left, top, place, onKeydown }
}
