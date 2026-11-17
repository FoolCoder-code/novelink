import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import OriginBadge from './UiOriginBadge.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

const mountBadge = (props: InstanceType<typeof OriginBadge>['$props']) => mount(OriginBadge, { props })

describe('OriginBadge', () => {
  it('shows 群組 with the download icon for the group origin', () => {
    const wrapper = mountBadge({ origin: 'group' })
    expect(wrapper.classes()).toContain('ob--group')
    expect(wrapper.find('.ob__text').text()).toBe('群組 Group')
    expect(wrapper.find('.ob__icon').classes()).toContain('lucide-arrow-down-to-line')
    expect(wrapper.find('.ob__icon').attributes('aria-hidden')).toBe('true')
  })

  it('shows 專案 with the bookmark icon for the project origin', () => {
    const wrapper = mountBadge({ origin: 'project' })
    expect(wrapper.classes()).toContain('ob--project')
    expect(wrapper.find('.ob__text').text()).toBe('專案 Project')
    expect(wrapper.find('.ob__icon').classes()).toContain('lucide-bookmark')
  })

  it('shows 已覆寫 with the pen icon for the overridden origin', () => {
    const wrapper = mountBadge({ origin: 'overridden' })
    expect(wrapper.classes()).toContain('ob--overridden')
    expect(wrapper.find('.ob__text').text()).toBe('已覆寫 Overridden')
    expect(wrapper.find('.ob__icon').classes()).toContain('lucide-pen-line')
  })

  it('gives each origin its own icon', () => {
    const icons = (['group', 'project', 'overridden'] as const).map((origin) =>
      mountBadge({ origin }).find('.ob__icon').html(),
    )
    expect(new Set(icons).size).toBe(3)
  })

  it('marks only the badge of the current view as current', () => {
    expect(mountBadge({ origin: 'project', current: true }).classes()).toContain('ob--current')
    expect(mountBadge({ origin: 'group' }).classes()).not.toContain('ob--current')
    expect(mountBadge({ origin: 'overridden', current: true }).classes()).toContain('ob--overridden')
  })

  it('replaces the text with a given name and keeps the origin in the accessible text', () => {
    const wrapper = mountBadge({ origin: 'group', text: '灰港群組' })
    expect(wrapper.find('.ob__text').text()).toBe('灰港群組')
    expect(wrapper.find('.ob__sr').text()).toBe('群組 Group:')
    expect(wrapper.element.textContent).toContain('群組 Group: 灰港群組')
  })

  it('does not add the accessible origin prefix when showing the default text', () => {
    expect(mountBadge({ origin: 'project' }).find('.ob__sr').exists()).toBe(false)
  })

  it('marks its kind and origin for the runner, and says when it is the origin of the open view', () => {
    const wrapper = mountBadge({ origin: 'project', current: true })
    expect(wrapper.attributes('data-ui')).toBe('origin-badge')
    expect(wrapper.attributes('data-origin')).toBe('project')
    expect(wrapper.attributes('data-current')).toBe('true')
    expect(mountBadge({ origin: 'group' }).attributes('data-current')).toBeUndefined()
  })
})

describe('OriginBadge timeline', () => {
  it('shows 時間軸 with the clock icon for the timeline origin', () => {
    const wrapper = mountBadge({ origin: 'timeline' })
    expect(wrapper.classes()).toContain('ob--timeline')
    expect(wrapper.find('.ob__text').text()).toBe('時間軸 Timeline')
    expect(wrapper.find('.ob__icon').classes()).toContain('lucide-clock')
  })
})
