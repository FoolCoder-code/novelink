import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import ViewBar from './ViewBar.vue'

const viewOptions = [
  { value: 'list', label: '清單 List', icon: 'list' as const },
  { value: 'table', label: '表格 Table', icon: 'table' as const },
  { value: 'grid', label: '卡片 Cards', icon: 'grid' as const },
]

function radios(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('[role="radio"]')
}

// Menus open on the body, outside the bar, so every bar is unmounted after its test.
const page = new DOMWrapper(document.body)
enableAutoUnmount(afterEach)

beforeEach(() => setActivePinia(createPinia()))

afterEach(() => {
  const language = useLanguageStore()
  language.setPrimary('zh-Hant')
  language.setSecondary('en')
})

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

const groupOptions = [
  { value: 'type', label: '類型' },
  { value: 'faction', label: '勢力' },
  { value: 'none', label: '無' },
]
const sortOptions = [
  { value: 'count', label: '次數' },
  { value: 'name', label: '名稱' },
]

describe('ViewBar menus', () => {
  it('renders only the control groups that have options', () => {
    const wrapper = mount(ViewBar, { props: { sortOptions, viewOptions } })
    const menus = wrapper.findAll('[aria-haspopup="menu"]')
    expect(menus.map((m) => m.text())).toEqual(['排序 Sort：次數'])
    expect(wrapper.findAll('[role="radiogroup"]')).toHaveLength(1)
  })

  it('shows the group and sort buttons with their current labels', () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, sortOptions, group: 'faction', sort: 'name' } })
    const menus = wrapper.findAll('button[aria-haspopup="menu"]')
    expect(menus.map((m) => m.text())).toEqual(['分組 Group：勢力', '排序 Sort：名稱'])
    expect(menus.map((m) => m.attributes('aria-expanded'))).toEqual(['false', 'false'])
  })

  it('uses the custom prefix labels', () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, groupLabel: '依', group: 'type' } })
    expect(wrapper.find('[aria-haspopup="menu"]').text()).toBe('依：類型')
  })

  it('opens the menu on click and marks the current item', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, group: 'faction' } })
    const button = wrapper.find('[aria-haspopup="menu"]')
    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('true')
    const menu = page.find('[role="menu"]')
    expect(menu.exists()).toBe(true)
    const items = menu.findAll('[role="menuitemradio"]')
    expect(items.map((i) => i.text())).toEqual(['類型', '勢力', '無'])
    expect(items.map((i) => i.attributes('aria-checked'))).toEqual(['false', 'true', 'false'])
  })

  it('opens the menu on the body above every layer', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    expect(page.get('[role="menu"]').element.parentElement).toBe(document.body)
  })

  it('closes the menu when the button is clicked again', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions } })
    const button = wrapper.find('[aria-haspopup="menu"]')
    await button.trigger('click')
    await button.trigger('click')
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('emits update:group with the value and closes on selection', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, group: 'type' }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    await page.findAll('[role="menuitemradio"]')[2].trigger('click')
    expect(wrapper.emitted('update:group')).toEqual([['none']])
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.find('[aria-haspopup="menu"]').element)
    wrapper.unmount()
  })

  it('emits update:sort on selection of the sort menu', async () => {
    const wrapper = mount(ViewBar, { props: { sortOptions, sort: 'count' } })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    await page.findAll('[role="menuitemradio"]')[1].trigger('click')
    expect(wrapper.emitted('update:sort')).toEqual([['name']])
    expect(wrapper.emitted('update:group')).toBeUndefined()
  })

  it('closes on an outside pointer down', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(page.find('[role="menu"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the menu open on a pointer down inside it', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    page.find('[role="menu"]').element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(page.find('[role="menu"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('allows only one menu open at a time', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, sortOptions }, attachTo: document.body })
    const [group, sort] = wrapper.findAll('[aria-haspopup="menu"]')
    await group.trigger('click')
    await sort.trigger('click')
    expect(page.findAll('[role="menu"]')).toHaveLength(1)
    expect(page.find('[role="menu"]').attributes('aria-label')).toBe('排序 Sort')
    expect(group.attributes('aria-expanded')).toBe('false')
    expect(sort.attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })
})

describe('ViewBar menu keyboard', () => {
  function items(_wrapper: ReturnType<typeof mount>) {
    return page.findAll('[role="menuitemradio"]')
  }

  it('opens with ArrowDown and focuses the current item', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions, group: 'faction' }, attachTo: document.body })
    const button = wrapper.find('[aria-haspopup="menu"]')
    await button.trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(items(wrapper)[1].element)
    wrapper.unmount()
  })

  it('focuses the first item when the menu opens with no checked item', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(items(wrapper)[0].element)
    wrapper.unmount()
  })

  it('moves with ArrowDown and ArrowUp, wrapping at both ends', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    await flushPromises()
    const list = items(wrapper)
    await list[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(list[1].element)
    await list[1].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(list[0].element)
    await list[0].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(list[2].element)
    await list[2].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(list[0].element)
    wrapper.unmount()
  })

  it('jumps to the first and last item with Home and End', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    await wrapper.find('[aria-haspopup="menu"]').trigger('click')
    await flushPromises()
    const list = items(wrapper)
    await list[0].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(list[2].element)
    await list[2].trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(list[0].element)
    wrapper.unmount()
  })

  it('closes on Escape and returns focus to the button without emitting', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    const button = wrapper.find('[aria-haspopup="menu"]')
    await button.trigger('click')
    await flushPromises()
    await items(wrapper)[1].trigger('keydown', { key: 'Escape' })
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button.element)
    expect(wrapper.emitted('update:group')).toBeUndefined()
    wrapper.unmount()
  })

  it('closes on Tab and returns focus to the button', async () => {
    const wrapper = mount(ViewBar, { props: { groupOptions }, attachTo: document.body })
    const button = wrapper.find('[aria-haspopup="menu"]')
    await button.trigger('click')
    await flushPromises()
    await items(wrapper)[0].trigger('keydown', { key: 'Tab' })
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(button.element)
    wrapper.unmount()
  })
})

describe('ViewBar language', () => {
  it('shows only the English default labels when the secondary language is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = mount(ViewBar, { props: { groupOptions, sortOptions } })
    const texts = wrapper.findAll('.nl-vb__menu').map((m) => m.text())
    expect(texts).toEqual(['Group：類型', 'Sort：次數'])
    wrapper.unmount()
  })

  it('keeps the menu label on one line and lets long bilingual labels ellipsize inside the bar', () => {
    expect(readRule('.nl-vb')).toMatch(/flex-wrap:\s*wrap/)
    expect(readRule('.nl-vb__menu')).toMatch(/max-width:\s*100%/)
    expect(readRule('.vb-trigger__text')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.vb-trigger__text')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.vb-trigger__text')).toMatch(/min-width:\s*0/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/db/ViewBar.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
