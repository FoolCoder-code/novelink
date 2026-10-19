import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { useKeybindShortcut, useShortcut } from './useShortcut'
import { PAGE_SWITCH_ACTIONS } from '@/stores/keybinds'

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

describe('useKeybindShortcut', () => {
  beforeEach(() => setActivePinia(createPinia()))

  function mountKeybind(handler: (action: string, event: KeyboardEvent) => void) {
    const Host = defineComponent({
      setup() {
        useKeybindShortcut(PAGE_SWITCH_ACTIONS, handler)
        return () => h('div')
      },
    })
    return mount(Host)
  }

  it('calls the handler with the action whose binding matches the key', () => {
    const handler = vi.fn()
    mountKeybind(handler)
    press({ key: '3', ctrlKey: true })
    expect(handler).toHaveBeenCalledWith('pageSwitch.3', expect.any(KeyboardEvent))
  })

  it('ignores keys without the binding modifier', () => {
    const handler = vi.fn()
    mountKeybind(handler)
    press({ key: '3' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('skips an event that a handler already prevented', () => {
    const handler = vi.fn()
    mountKeybind(handler)
    window.addEventListener('keydown', (event) => event.preventDefault(), { once: true, capture: true })
    press({ key: '3', ctrlKey: true })
    expect(handler).not.toHaveBeenCalled()
  })
})
