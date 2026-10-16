import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useShortcut } from './useShortcut'

function mountWith(handler: (event: KeyboardEvent) => void) {
  const Host = defineComponent({
    setup() {
      useShortcut('mod+k', handler)
      return () => h('div')
    },
  })
  return mount(Host)
}

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { cancelable: true, ...init })
  window.dispatchEvent(event)
  return event
}

describe('useShortcut', () => {
  it('runs the handler on Ctrl+K and prevents the default action', () => {
    const handler = vi.fn()
    mountWith(handler)
    const event = press({ key: 'k', ctrlKey: true })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('matches the key case-insensitively', () => {
    const handler = vi.fn()
    mountWith(handler)
    press({ key: 'K', ctrlKey: true })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('ignores K without the modifier', () => {
    const handler = vi.fn()
    mountWith(handler)
    press({ key: 'k' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('removes the listener on unmount', () => {
    const handler = vi.fn()
    const wrapper = mountWith(handler)
    wrapper.unmount()
    press({ key: 'k', ctrlKey: true })
    expect(handler).not.toHaveBeenCalled()
  })
})
