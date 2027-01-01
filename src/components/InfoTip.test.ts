import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InfoTip from './InfoTip.vue'

const mounted: VueWrapper[] = []

function mountTip(text = '關閉時，右側面板只在有內容時顯示') {
  return track(mount(InfoTip, { props: { text }, attachTo: document.body }))
}

function track<T extends VueWrapper>(w: T): T {
  mounted.push(w)
  return w
}

function hostWith(onKeydown: () => void): HTMLElement {
  const host = document.createElement('div')
  host.addEventListener('keydown', onKeydown)
  document.body.appendChild(host)
  return host
}

function isShown(w: VueWrapper): boolean {
  return (tooltipOf(w).element as HTMLElement).style.display !== 'none'
}

// The bubble lives on the body; the trigger names it with aria-describedby.
function tooltipOf(w: VueWrapper) {
  const id = w.get('button').attributes('aria-describedby')
  return new DOMWrapper(document.getElementById(id!)!)
}

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('InfoTip', () => {
  it('is a labelled button described by its tooltip, hidden at first', () => {
    const w = mountTip()
    const button = w.get('button')
    expect(button.attributes('aria-label')).toBe('說明 Info')
    expect(button.attributes('type')).toBe('button')
    expect(tooltipOf(w).text()).toBe('關閉時，右側面板只在有內容時顯示')
    expect(button.attributes('aria-describedby')).toBe(tooltipOf(w).attributes('id'))
    expect(isShown(w)).toBe(false)
  })

  it('shows on hover and hides when the pointer leaves', async () => {
    const w = mountTip()
    await w.get('.info-tip').trigger('mouseenter')
    expect(isShown(w)).toBe(true)
    await w.get('.info-tip').trigger('mouseleave')
    expect(isShown(w)).toBe(false)
  })

  it('stays open while the pointer moves from the trigger onto the tooltip', async () => {
    const w = mountTip()
    await w.get('.info-tip').trigger('mouseenter')
    await w.get('.info-tip').trigger('mouseleave')
    await tooltipOf(w).trigger('mouseenter')
    expect(isShown(w)).toBe(true)
    await tooltipOf(w).trigger('mouseleave')
    expect(isShown(w)).toBe(false)
  })

  it('renders a slot in place of the text, with a trigger label', async () => {
    const w = track(mount(InfoTip, {
      props: { triggerLabel: '版本歷程設定' },
      slots: { default: '<a href="#settings">在設定中調整</a>' },
      attachTo: document.body,
    }))
    expect(w.get('button').attributes('aria-label')).toBe('版本歷程設定')
    expect(tooltipOf(w).find('a').text()).toBe('在設定中調整')
  })

  it('keeps the tooltip open while focus moves into its link and closes when focus leaves it', async () => {
    const w = track(mount(InfoTip, { props: { text: 'x' }, slots: { default: '<a href="#settings">調整</a>' }, attachTo: document.body }))
    const button = w.get('button').element as HTMLButtonElement
    const link = tooltipOf(w).get('a').element as HTMLAnchorElement
    await w.get('button').trigger('focus')
    button.dispatchEvent(new FocusEvent('blur', { relatedTarget: link }))
    await w.vm.$nextTick()
    expect(isShown(w)).toBe(true)
    link.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
    await w.vm.$nextTick()
    expect(isShown(w)).toBe(false)
  })

  it('shows on keyboard focus and hides on blur', async () => {
    const w = mountTip()
    await w.get('button').trigger('focus')
    expect(isShown(w)).toBe(true)
    await w.get('button').trigger('blur')
    expect(isShown(w)).toBe(false)
  })

  it('stays open while focused after the pointer leaves', async () => {
    const w = mountTip()
    await w.get('button').trigger('focus')
    await w.get('.info-tip').trigger('mouseenter')
    await w.get('.info-tip').trigger('mouseleave')
    expect(isShown(w)).toBe(true)
  })

  it('dismisses on Escape and stops the event from reaching outer listeners', async () => {
    const outer = vi.fn()
    const host = hostWith(outer)
    const w = track(mount(InfoTip, { props: { text: 'x' }, attachTo: host }))
    await w.get('button').trigger('focus')
    await w.get('button').trigger('keydown', { key: 'Escape' })
    expect(isShown(w)).toBe(false)
    expect(outer).not.toHaveBeenCalled()
    host.remove()
  })

  it('lets Escape through when the tooltip is already hidden', async () => {
    const outer = vi.fn()
    const host = hostWith(outer)
    const w = track(mount(InfoTip, { props: { text: 'x' }, attachTo: host }))
    await w.get('button').trigger('keydown', { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
    host.remove()
  })

  it('shows again on focus after Escape dismissed it', async () => {
    const w = mountTip()
    await w.get('button').trigger('focus')
    await w.get('button').trigger('keydown', { key: 'Escape' })
    await w.get('button').trigger('blur')
    await w.get('button').trigger('focus')
    expect(isShown(w)).toBe(true)
  })

  it('lives on the body, so no scroll box around the trigger cuts it off', () => {
    const w = mountTip()
    expect(tooltipOf(w).element.parentElement).toBe(document.body)
    expect(w.element.contains(tooltipOf(w).element)).toBe(false)
  })

  it('ends at the trigger right edge when the bubble would overflow the window', async () => {
    vi.stubGlobal('innerWidth', 400)
    const w = mountTip()
    const button = w.get('button').element as HTMLButtonElement
    const bubble = tooltipOf(w).element as HTMLElement
    button.getBoundingClientRect = () => rect({ left: 360, right: 380, bottom: 20, height: 20 })
    bubble.getBoundingClientRect = () => rect({ width: 240, height: 40 })
    await w.get('button').trigger('focus')
    await flushPromises()
    expect(bubble.style.left).toBe('140px')
    expect(bubble.style.top).toBe('26px')
    expect(bubble.classList).not.toContain('info-tip__tip--above')
  })

  it('places the bubble above when it would overflow the bottom edge', async () => {
    vi.stubGlobal('innerHeight', 300)
    const w = mountTip()
    const button = w.get('button').element as HTMLButtonElement
    const bubble = tooltipOf(w).element as HTMLElement
    button.getBoundingClientRect = () => rect({ left: 10, bottom: 290, height: 20 })
    bubble.getBoundingClientRect = () => rect({ width: 120, height: 40 })
    await w.get('button').trigger('focus')
    await flushPromises()
    expect(bubble.classList).toContain('info-tip__tip--above')
    expect(bubble.style.top).toBe('224px')
  })

  it('hides when anything scrolls, since it does not follow the trigger', async () => {
    const w = mountTip()
    await w.get('button').trigger('focus')
    await flushPromises()
    document.body.dispatchEvent(new Event('scroll'))
    await flushPromises()
    expect(isShown(w)).toBe(false)
  })

  it('moves Tab from the trigger into its link, and from the link on past the trigger', async () => {
    const after = document.createElement('button')
    const host = document.createElement('div')
    document.body.append(host, after)
    const w = track(mount(InfoTip, { props: { text: 'x' }, slots: { default: '<a href="#settings">調整</a>' }, attachTo: host }))
    const button = w.get('button').element as HTMLButtonElement
    const link = tooltipOf(w).get('a').element as HTMLAnchorElement
    button.focus()
    await w.get('button').trigger('focus')
    await w.get('button').trigger('keydown', { key: 'Tab' })
    expect(document.activeElement).toBe(link)
    await tooltipOf(w).get('a').trigger('keydown', { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(button)
    link.focus()
    await tooltipOf(w).get('a').trigger('keydown', { key: 'Tab' })
    expect(document.activeElement).toBe(after)
    host.remove()
    after.remove()
  })

  it('hands focus back to the trigger when Escape closes it from its link', async () => {
    const w = track(mount(InfoTip, { props: { text: 'x' }, slots: { default: '<a href="#settings">調整</a>' }, attachTo: document.body }))
    await w.get('button').trigger('focus')
    const link = tooltipOf(w).get('a').element as HTMLAnchorElement
    link.focus()
    await tooltipOf(w).get('a').trigger('keydown', { key: 'Escape' })
    expect(isShown(w)).toBe(false)
    expect(document.activeElement).toBe(w.get('button').element)
  })
})

function rect(p: Partial<{ left: number; right: number; bottom: number; width: number; height: number }>): DOMRect {
  const left = p.left ?? 0
  const width = p.width ?? 0
  const height = p.height ?? 0
  const bottom = p.bottom ?? height
  return { x: left, y: bottom - height, left, top: bottom - height, right: p.right ?? left + width, bottom, width, height, toJSON: () => ({}) } as DOMRect
}
