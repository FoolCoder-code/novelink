import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ResizablePane from './ResizablePane.vue'

const LABEL = '側欄寬度 Sidebar width'

function make(props: { modelValue: number; side?: 'left' | 'right'; min?: number; max?: number }) {
  return mount(ResizablePane, {
    props: { min: 200, max: 400, label: LABEL, ...props },
    slots: { default: '<p>content</p>' },
  })
}

function handle(wrapper: ReturnType<typeof make>) {
  return wrapper.get('[role="separator"]')
}

function rootWidth(wrapper: ReturnType<typeof make>) {
  return (wrapper.get('.nl-pane').element as HTMLElement).style.width
}

function pointer(type: string, clientX: number) {
  return new MouseEvent(type, { clientX, button: 0, bubbles: true })
}

describe('ResizablePane', () => {
  it('exposes separator aria attributes and sets root width', () => {
    const wrapper = make({ modelValue: 300 })
    const sep = handle(wrapper)
    expect(sep.attributes('aria-orientation')).toBe('vertical')
    expect(sep.attributes('aria-valuemin')).toBe('200')
    expect(sep.attributes('aria-valuemax')).toBe('400')
    expect(sep.attributes('aria-valuenow')).toBe('300')
    expect(sep.attributes('aria-label')).toBe(LABEL)
    expect(sep.attributes('tabindex')).toBe('0')
    expect(rootWidth(wrapper)).toBe('300px')
    expect(wrapper.text()).toContain('content')
  })

  it('clamps the rendered width to [min, max]', () => {
    const wrapper = make({ modelValue: 500 })
    expect(rootWidth(wrapper)).toBe('400px')
    expect(handle(wrapper).attributes('aria-valuenow')).toBe('400')
  })

  it('moves by 8px with ArrowRight and ArrowLeft on a right handle', async () => {
    const wrapper = make({ modelValue: 300 })
    await handle(wrapper).trigger('keydown', { key: 'ArrowRight' })
    await handle(wrapper).trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[308], [292]])
  })

  it('clamps arrow key changes at the bounds', async () => {
    const high = make({ modelValue: 398 })
    await handle(high).trigger('keydown', { key: 'ArrowRight' })
    expect(high.emitted('update:modelValue')).toEqual([[400]])

    const low = make({ modelValue: 202 })
    await handle(low).trigger('keydown', { key: 'ArrowLeft' })
    expect(low.emitted('update:modelValue')).toEqual([[200]])
  })

  it('sets min on Home and max on End', async () => {
    const wrapper = make({ modelValue: 300 })
    await handle(wrapper).trigger('keydown', { key: 'Home' })
    await handle(wrapper).trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[200], [400]])
  })

  it('emits clamped widths while dragging and stops after pointerup', () => {
    const wrapper = make({ modelValue: 300 })
    handle(wrapper).element.dispatchEvent(pointer('pointerdown', 300))
    window.dispatchEvent(pointer('pointermove', 340))
    window.dispatchEvent(pointer('pointermove', 900))
    window.dispatchEvent(pointer('pointermove', 0))
    window.dispatchEvent(pointer('pointerup', 0))
    window.dispatchEvent(pointer('pointermove', 350))
    expect(wrapper.emitted('update:modelValue')).toEqual([[340], [400], [200]])
  })

  it('removes window listeners when unmounted mid-drag', () => {
    const wrapper = make({ modelValue: 300 })
    handle(wrapper).element.dispatchEvent(pointer('pointerdown', 300))
    wrapper.unmount()
    window.dispatchEvent(pointer('pointermove', 340))
    window.dispatchEvent(pointer('pointerup', 0))
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('resets to min on double-click', async () => {
    const wrapper = make({ modelValue: 350 })
    await handle(wrapper).trigger('dblclick')
    expect(wrapper.emitted('update:modelValue')).toEqual([[200]])
  })

  it('inverts direction for a left handle', async () => {
    const wrapper = make({ modelValue: 300, side: 'left' })
    await handle(wrapper).trigger('keydown', { key: 'ArrowLeft' })
    await handle(wrapper).trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[308], [292]])

    handle(wrapper).element.dispatchEvent(pointer('pointerdown', 300))
    window.dispatchEvent(pointer('pointermove', 260))
    window.dispatchEvent(pointer('pointerup', 0))
    expect(wrapper.emitted('update:modelValue')?.[2]).toEqual([340])
  })
})
