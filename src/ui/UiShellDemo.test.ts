import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vitest'
import UiShellDemo from './UiShellDemo.vue'

let mounted: ReturnType<typeof mount> | null = null
afterEach(() => { mounted?.unmount(); mounted = null })

describe('UiShellDemo', () => {
  it.each(['light', 'dark'])('shows a whole shell in the %s theme, built from the shared pieces', (theme) => {
    mounted = mount(UiShellDemo, { global: { plugins: [createPinia()] }, attachTo: document.body })
    const frame = mounted.get(`section[data-theme="${theme}"]`)
    for (const region of ['rail', 'sidebar', 'main', 'inspector', 'status']) expect(frame.find(`[data-region="${region}"]`).exists(), region).toBe(true)
    expect(frame.find('[data-ui="page-header"]').exists()).toBe(true)
    expect(frame.findAll('[data-ui="panel"]').length).toBeGreaterThan(0)
  })
})
