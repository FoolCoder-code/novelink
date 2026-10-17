import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InfoTip from './InfoTip.vue'

function mountTip(text = '關閉時，右側面板只在有內容時顯示') {
  return mount(InfoTip, { props: { text } })
}

function hostWith(onKeydown: () => void): HTMLElement {
  const host = document.createElement('div')
  host.addEventListener('keydown', onKeydown)
  document.body.appendChild(host)
  return host
}

function isShown(w: ReturnType<typeof mountTip>): boolean {
  return (tooltipOf(w).element as HTMLElement).style.display !== 'none'
}

function tooltipOf(w: ReturnType<typeof mountTip>) {
  return w.get('[role="tooltip"]')
}

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.restoreAllMocks()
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
    await w.get('button').trigger('mouseenter')
    expect(isShown(w)).toBe(true)
    await w.get('button').trigger('mouseleave')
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
    await w.get('button').trigger('mouseenter')
    await w.get('button').trigger('mouseleave')
    expect(isShown(w)).toBe(true)
  })

  it('dismisses on Escape and stops the event from reaching outer listeners', async () => {
    const outer = vi.fn()
    const host = hostWith(outer)
    const w = mount(InfoTip, { props: { text: 'x' }, attachTo: host })
    await w.get('button').trigger('focus')
    await w.get('button').trigger('keydown', { key: 'Escape' })
    expect(isShown(w)).toBe(false)
    expect(outer).not.toHaveBeenCalled()
    w.unmount()
    host.remove()
  })

  it('lets Escape through when the tooltip is already hidden', async () => {
    const outer = vi.fn()
    const host = hostWith(outer)
    const w = mount(InfoTip, { props: { text: 'x' }, attachTo: host })
    await w.get('button').trigger('keydown', { key: 'Escape' })
    expect(outer).toHaveBeenCalledTimes(1)
    w.unmount()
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

  it('flips to the end edge when the bubble would overflow the viewport', async () => {
    vi.stubGlobal('innerWidth', 400)
    const w = mountTip()
    const button = w.get('button').element as HTMLButtonElement
    const bubble = tooltipOf(w).element as HTMLElement
    button.getBoundingClientRect = () => rect({ left: 360, bottom: 20 })
    bubble.getBoundingClientRect = () => rect({ width: 240, height: 40 })
    await w.get('button').trigger('focus')
    await flushPromises()
    expect(bubble.classList).toContain('info-tip__tip--end')
    expect(bubble.classList).not.toContain('info-tip__tip--above')
    vi.unstubAllGlobals()
  })

  it('places the bubble above when it would overflow the bottom edge', async () => {
    vi.stubGlobal('innerHeight', 300)
    const w = mountTip()
    const button = w.get('button').element as HTMLButtonElement
    const bubble = tooltipOf(w).element as HTMLElement
    button.getBoundingClientRect = () => rect({ left: 10, bottom: 290 })
    bubble.getBoundingClientRect = () => rect({ width: 120, height: 40 })
    await w.get('button').trigger('focus')
    await flushPromises()
    expect(bubble.classList).toContain('info-tip__tip--above')
    vi.unstubAllGlobals()
  })
})

function rect(p: Partial<{ left: number; bottom: number; width: number; height: number }>): DOMRect {
  const left = p.left ?? 0
  const width = p.width ?? 0
  const height = p.height ?? 0
  const bottom = p.bottom ?? height
  return { x: left, y: bottom - height, left, top: bottom - height, right: left + width, bottom, width, height, toJSON: () => ({}) } as DOMRect
}
