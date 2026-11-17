import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import UiTabs from './UiTabs.vue'

const tabs = [
  { id: 'plot', label: '線圖', panel: 'panel-plot' },
  { id: 'list', label: '清單', panel: 'panel-list' },
  { id: 'map', label: '地圖', disabled: true },
]

let mounted: VueWrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

/** A parent that keeps the model, as a page would. */
function mountTabs(modelValue = 'plot') {
  const wrapper = mount(UiTabs, {
    props: { tabs, modelValue, label: '檢視', 'onUpdate:modelValue': (value: string) => void wrapper.setProps({ modelValue: value }) },
    attachTo: document.body,
  })
  mounted = wrapper
  return wrapper
}

const tabEls = (wrapper: VueWrapper) => wrapper.findAll('[role="tab"]')

describe('UiTabs', () => {
  it('is a tablist with a name and one tab per item', () => {
    const wrapper = mountTabs()
    expect(wrapper.attributes('role')).toBe('tablist')
    expect(wrapper.attributes('aria-label')).toBe('檢視')
    expect(tabEls(wrapper).map((t) => t.text())).toEqual(['線圖', '清單', '地圖'])
  })

  it('marks its kinds for the runner', () => {
    const wrapper = mountTabs()
    expect(wrapper.attributes('data-ui')).toBe('tabs')
    for (const tab of tabEls(wrapper)) expect(tab.attributes('data-ui')).toBe('tab')
  })

  it('marks the chosen tab selected and puts only it in the tab order', () => {
    const [plot, list] = tabEls(mountTabs('list'))
    expect(list.attributes('aria-selected')).toBe('true')
    expect(list.attributes('tabindex')).toBe('0')
    expect(plot.attributes('aria-selected')).toBe('false')
    expect(plot.attributes('tabindex')).toBe('-1')
  })

  it('selects a tab on click', async () => {
    const wrapper = mountTabs()
    await tabEls(wrapper)[1].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['list']])
  })

  it('does not select a disabled tab', async () => {
    const wrapper = mountTabs()
    const map = tabEls(wrapper)[2]
    expect(map.attributes('disabled')).toBeDefined()
    await map.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('moves to the next tab on ArrowRight, focusing it and selecting it', async () => {
    const wrapper = mountTabs()
    await tabEls(wrapper)[0].trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['list']])
    expect(document.activeElement).toBe(tabEls(wrapper)[1].element)
  })

  it('wraps from the last enabled tab to the first on ArrowRight, skipping a disabled one', async () => {
    const wrapper = mountTabs('list')
    await tabEls(wrapper)[1].trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['plot']])
  })

  it('wraps from the first tab to the last enabled one on ArrowLeft', async () => {
    const wrapper = mountTabs('plot')
    await tabEls(wrapper)[0].trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['list']])
  })

  it('jumps to the first and last enabled tab on Home and End', async () => {
    const wrapper = mountTabs('list')
    await tabEls(wrapper)[1].trigger('keydown', { key: 'Home' })
    await tabEls(wrapper)[0].trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['plot'], ['list']])
  })

  it('ignores other keys', async () => {
    const wrapper = mountTabs()
    await tabEls(wrapper)[0].trigger('keydown', { key: 'a' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('links a tab to its panel when it names one', () => {
    const [plot, , map] = tabEls(mountTabs())
    expect(plot.attributes('aria-controls')).toBe('panel-plot')
    expect(map.attributes('aria-controls')).toBeUndefined()
  })

  it('can lie out vertically, answering to all four arrows, and name each tab for its panel', async () => {
    const withIds = [
      { id: 'a', label: '一般', domId: 'tab-a', panel: 'panel-a' },
      { id: 'b', label: '外觀', domId: 'tab-b', panel: 'panel-b' },
    ]
    const wrapper = mount(UiTabs, {
      props: { tabs: withIds, modelValue: 'a', label: '分頁', orientation: 'vertical', 'onUpdate:modelValue': (v: string) => void wrapper.setProps({ modelValue: v }) },
      attachTo: document.body,
    })
    mounted = wrapper
    expect(wrapper.attributes('aria-orientation')).toBe('vertical')
    expect(wrapper.get('#tab-a').attributes('aria-controls')).toBe('panel-a')
    await wrapper.get('#tab-a').trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.get('#tab-b').attributes('aria-selected')).toBe('true')
    await wrapper.get('#tab-b').trigger('keydown', { key: 'ArrowUp' })
    expect(wrapper.get('#tab-a').attributes('aria-selected')).toBe('true')
    await wrapper.get('#tab-a').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.get('#tab-b').attributes('aria-selected')).toBe('true')
  })

  it('ignores the vertical arrows when it is horizontal', async () => {
    const wrapper = mountTabs()
    await tabEls(wrapper)[0].trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.props('modelValue')).toBe('plot')
    expect(wrapper.attributes('aria-orientation')).toBeUndefined()
  })
})
