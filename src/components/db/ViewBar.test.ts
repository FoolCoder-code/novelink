import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ViewBar from './ViewBar.vue'

const viewOptions = [
  { value: 'list', label: '清單 List', icon: 'list' as const },
  { value: 'table', label: '表格 Table', icon: 'table' as const },
  { value: 'grid', label: '卡片 Cards', icon: 'grid' as const },
]

function radios(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('[role="radio"]')
}

describe('ViewBar view switch', () => {
  it('renders only the view switch when only view options are given', () => {
    const wrapper = mount(ViewBar, { props: { viewOptions } })
    expect(wrapper.find('[role="radiogroup"]').attributes('aria-label')).toBe('檢視方式 View mode')
    expect(wrapper.findAll('[aria-haspopup]')).toHaveLength(0)
    expect(radios(wrapper)).toHaveLength(3)
  })

  it('renders no switch when no view options are given', () => {
    const wrapper = mount(ViewBar, { props: { groupOptions: [{ value: 'a', label: 'A' }] } })
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false)
  })

  it('labels each radio and marks the selected one', () => {
    const wrapper = mount(ViewBar, { props: { viewOptions, view: 'table' } })
    const items = radios(wrapper)
    expect(items.map((i) => i.attributes('aria-label'))).toEqual(['清單 List', '表格 Table', '卡片 Cards'])
    expect(items.map((i) => i.attributes('aria-checked'))).toEqual(['false', 'true', 'false'])
  })

  it('keeps a single tab stop on the selected radio', () => {
    const wrapper = mount(ViewBar, { props: { viewOptions, view: 'grid' } })
    expect(radios(wrapper).map((i) => i.attributes('tabindex'))).toEqual(['-1', '-1', '0'])
  })

  it('uses the first radio as tab stop when no view is selected', () => {
    const wrapper = mount(ViewBar, { props: { viewOptions } })
    expect(radios(wrapper).map((i) => i.attributes('tabindex'))).toEqual(['0', '-1', '-1'])
  })

  it('emits update:view on click', async () => {
    const wrapper = mount(ViewBar, { props: { viewOptions, view: 'list' } })
    await radios(wrapper)[1].trigger('click')
    expect(wrapper.emitted('update:view')).toEqual([['table']])
  })

  it('moves and selects with ArrowRight and ArrowLeft, wrapping at the ends', async () => {
    const wrapper = mount(ViewBar, { props: { viewOptions, view: 'list' }, attachTo: document.body })
    const items = radios(wrapper)
    await items[0].trigger('keydown', { key: 'ArrowRight' })
    await items[2].trigger('keydown', { key: 'ArrowRight' })
    await items[0].trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('update:view')).toEqual([['table'], ['list'], ['grid']])
    expect(document.activeElement).toBe(items[2].element)
    wrapper.unmount()
  })

  it('jumps to the first and last radio with Home and End', async () => {
    const wrapper = mount(ViewBar, { props: { viewOptions, view: 'table' }, attachTo: document.body })
    const items = radios(wrapper)
    await items[1].trigger('keydown', { key: 'End' })
    await items[2].trigger('keydown', { key: 'Home' })
    expect(wrapper.emitted('update:view')).toEqual([['grid'], ['list']])
    expect(document.activeElement).toBe(items[0].element)
    wrapper.unmount()
  })

  it('adds the compact class only when compact is set', () => {
    const plain = mount(ViewBar, { props: { viewOptions } })
    const compact = mount(ViewBar, { props: { viewOptions, compact: true } })
    expect(plain.classes()).not.toContain('nl-vb--compact')
    expect(compact.classes()).toContain('nl-vb--compact')
  })
})
