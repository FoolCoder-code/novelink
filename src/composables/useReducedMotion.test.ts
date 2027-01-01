import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import StatusFlashSetting from '@/components/settings/StatusFlashSetting.vue'
import { tipText } from '@/bodyPopups'

vi.mock('@/api/registry')

/** A matchMedia whose reduced-motion answer the test sets, with its change listeners. */
function stubMotion(reduce: boolean) {
  const listeners: (() => void)[] = []
  const query = { matches: reduce, addEventListener: (_: string, fn: () => void) => listeners.push(fn), removeEventListener: () => {} }
  vi.stubGlobal('matchMedia', () => query)
  return { set: (value: boolean) => ((query.matches = value), listeners.forEach((fn) => fn())) }
}

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => vi.unstubAllGlobals())

describe('motion switches while the system asks for less motion', () => {
  it('dim, cannot be used, and say where the system setting is', async () => {
    stubMotion(true)
    const wrapper = mount(StatusFlashSetting)
    const rows = wrapper.findAll('.nl-switch')
    expect(rows.every((row) => row.classes().includes('nl-locked') && row.attributes('aria-disabled') === 'true')).toBe(true)
    expect(wrapper.findAll('button[role="switch"]').every((b) => b.attributes('inert') !== undefined)).toBe(true)
    expect(wrapper.html() + tipText(wrapper)).toContain('動畫效果')
  })

  it('come back as soon as the system allows motion again', async () => {
    const motion = stubMotion(true)
    const wrapper = mount(StatusFlashSetting)
    motion.set(false)
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.nl-switch').some((row) => row.classes().includes('nl-locked'))).toBe(false)
  })
})

describe('window close', () => {
  it('allows the close guard to destroy the window, which it does once the user lets it close', () => {
    // A close-requested listener makes Tauri hold the close and call destroy() from the page.
    const caps = JSON.parse(readFileSync(resolve(__dirname, '../../src-tauri/capabilities/default.json'), 'utf-8')) as { permissions: string[] }
    expect(caps.permissions).toContain('core:window:allow-destroy')
  })
})
