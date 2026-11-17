import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import UiGallery from './UiGallery.vue'

let mounted: VueWrapper | null = null
beforeEach(() => setActivePinia(createPinia()))
// Unmount even when a test fails, so a leftover gallery cannot confuse the next one.
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

const KINDS = ['button', 'input', 'select', 'slider', 'switch', 'tabs', 'icon', 'icon-button', 'axis', 'marker', 'stat', 'meter', 'row', 'disclosure', 'shape', 'panel', 'status', 'tag', 'menu', 'field', 'choice', 'switch-row', 'info-tip', 'stack', 'textarea', 'origin-badge', 'view-bar', 'field-box', 'image-box', 'chip-button', 'date-range']
const mountGallery = () => {
  mounted = mount(UiGallery, { global: { plugins: [createPinia()] }, attachTo: document.body })
  return mounted
}

describe('UiGallery', () => {
  it.each(['light', 'dark'])('shows every kind of component in the %s theme', (theme) => {
    const wrapper = mountGallery()
    const panel = wrapper.get(`section[data-theme="${theme}"]`)
    for (const kind of KINDS) expect(panel.findAll(`[data-ui^="${kind}"]`).length, `${theme} ${kind}`).toBeGreaterThan(0)
    expect(panel.findAll('[data-lane]').length, `${theme} lanes`).toBeGreaterThan(0)
  })

  it('draws no pulse lines until the pulse switch is turned on', async () => {
    const wrapper = mountGallery()
    const panel = wrapper.get('section[data-theme="light"]')
    expect(panel.find('[data-ui="pulse"]').exists()).toBe(false)
    await panel.get('#light-switch-pulse').setValue(true)
    expect(panel.find('[data-ui="pulse"]').exists()).toBe(true)
  })

  it('gives every field a label, so each one can be reached and read', () => {
    const wrapper = mountGallery()
    const fields = wrapper.findAll('[data-ui="input"], [data-ui="select"], [data-ui="slider"], [data-ui="switch"]')
    expect(fields.length).toBeGreaterThan(0)
    for (const field of fields) {
      const element = field.element as HTMLInputElement
      const labelled = (element.labels?.length ?? 0) > 0 || !!field.attributes('aria-label') || !!field.attributes('aria-labelledby')
      expect(labelled, field.html().slice(0, 80)).toBe(true)
    }
  })

  it('uses each id once, so the label of one theme never points at the other', () => {
    const wrapper = mountGallery()
    const ids = wrapper.findAll('[id]').map((e) => e.attributes('id'))
    expect(new Set(ids).size).toBe(ids.length)
  })
})
