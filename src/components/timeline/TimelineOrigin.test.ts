import { readFileSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import TimelineOrigin from './TimelineOrigin.vue'
import TimelineLegend from './TimelineLegend.vue'

beforeEach(() => setActivePinia(createPinia()))

describe('TimelineOrigin', () => {
  it('anchors its hidden text, so a long list cannot stretch the page', () => {
    const css = readFileSync('src/components/timeline/TimelineOrigin.vue', 'utf8')
    expect(css).toMatch(/\.tlo \{[^}]*position: relative/)
  })

  it('names each origin for assistive tech and the tooltip', () => {
    for (const [origin, text] of [
      ['overridden', '覆寫'],
      ['inherited', '繼承'],
      ['project', '專案'],
    ] as const) {
      const wrapper = mount(TimelineOrigin, { props: { origin } })
      expect(wrapper.attributes('title')).toContain(text)
      expect(wrapper.find('.tlo__sr').text()).toContain(text)
    }
  })

  it('renders exactly one icon and shows the text only when asked', () => {
    const icon = mount(TimelineOrigin, { props: { origin: 'inherited' } })
    expect(icon.findAll('svg')).toHaveLength(1)
    expect(icon.find('.tlo__text').exists()).toBe(false)
    expect(mount(TimelineOrigin, { props: { origin: 'inherited', withText: true } }).find('.tlo__text').text()).toBe('繼承 Inherited')
  })

  it('uses a different icon for each origin', () => {
    const paths = (origin: 'overridden' | 'inherited' | 'project') =>
      mount(TimelineOrigin, { props: { origin } }).find('svg').html()
    expect(new Set([paths('overridden'), paths('inherited'), paths('project')]).size).toBe(3)
  })
})

describe('TimelineLegend', () => {
  it('lists the given origins as icon and text pairs', () => {
    const wrapper = mount(TimelineLegend, { props: { origins: ['overridden', 'inherited', 'project'] } })
    const items = wrapper.findAll('li')
    expect(items).toHaveLength(3)
    expect(items.map((li) => li.text())).toEqual(['覆寫 Overridden', '繼承 Inherited', '專案 Project'])
    expect(wrapper.find('ul').attributes('aria-label')).toContain('圖例')
  })

  it('renders nothing when no origin applies', () => {
    const wrapper = mount(TimelineLegend, { props: { origins: [] } })
    expect(wrapper.find('ul').exists()).toBe(false)
  })
})
