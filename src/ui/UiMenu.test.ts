import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiMenu from './UiMenu.vue'
import UiMenuItem from './UiMenuItem.vue'
import UiStatusMark from './UiStatusMark.vue'
import UiTag from './UiTag.vue'

const build = (open: boolean) =>
  mount(UiMenu, { props: { label: '更多動作', open }, slots: { default: '<button role="menuitem">封存</button>' } })

describe('UiMenu', () => {
  it('has a named trigger and shows no menu until it is open', () => {
    const menu = build(false)
    const trigger = menu.get('[aria-label="更多動作"]')
    expect(trigger.attributes('aria-haspopup')).toBe('menu')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(menu.find('[role="menu"]').exists()).toBe(false)
  })

  it('asks to open and to close when the trigger is pressed', async () => {
    const closed = build(false)
    await closed.get('[aria-label="更多動作"]').trigger('click')
    expect(closed.emitted('update:open')).toEqual([[true]])
    const open = build(true)
    expect(open.get('[aria-label="更多動作"]').attributes('aria-expanded')).toBe('true')
    await open.get('[aria-label="更多動作"]').trigger('click')
    expect(open.emitted('update:open')).toEqual([[false]])
  })

  it('shows its items laid over the page on purpose, and closes on Escape', async () => {
    const menu = build(true)
    const list = menu.get('[role="menu"]')
    expect(list.attributes('data-layered')).toBeDefined()
    expect(list.text()).toContain('封存')
    await list.trigger('keydown', { key: 'Escape' })
    expect(menu.emitted('update:open')).toEqual([[false]])
  })

  it('draws its trigger with an icon, not a text glyph', () => {
    const trigger = build(false).get('[aria-label="更多動作"]')
    expect(trigger.find('svg').exists()).toBe(true)
    expect(trigger.text()).toBe('')
  })

  it('has items that are buttons with the menuitem role, and can be disabled', async () => {
    const item = mount(UiMenuItem, { props: { disabled: true }, slots: { default: '刪除' } })
    expect(item.attributes('role')).toBe('menuitem')
    expect(item.attributes('disabled')).toBeDefined()
    expect(item.attributes('data-ui')).toBe('menu-item')
  })
})

describe('UiStatusMark', () => {
  it.each(['open', 'closed', 'missing'] as const)('shows the %s state by its own form and names it', (state) => {
    const mark = mount(UiStatusMark, { props: { state, label: '使用中' } })
    expect(mark.attributes('data-state')).toBe(state)
    expect(mark.attributes('role')).toBe('img')
    expect(mark.attributes('aria-label')).toBe('使用中')
    expect(mark.attributes('data-ui')).toBe('status')
  })
})

describe('UiTag removable', () => {
  it('can carry a named remove button drawn with an icon, and says when it is pressed', async () => {
    const tag = mount(UiTag, { props: { removeLabel: '移除 奇幻' }, slots: { default: '奇幻' } })
    const remove = tag.get('[data-ui="tag-remove"]')
    expect(remove.attributes('aria-label')).toBe('移除 奇幻')
    expect(remove.find('svg').exists()).toBe(true)
    expect(tag.text()).toBe('奇幻')
    await remove.trigger('click')
    expect(tag.emitted('remove')).toHaveLength(1)
  })

  it('has no remove button unless it is given a label', () => {
    expect(mount(UiTag, { slots: { default: 'x' } }).find('[data-ui="tag-remove"]').exists()).toBe(false)
  })
})

describe('UiTag', () => {
  it('shows a short boxed word', () => {
    const tag = mount(UiTag, { slots: { default: 'PROJECT' } })
    expect(tag.text()).toBe('PROJECT')
    expect(tag.attributes('data-ui')).toBe('tag')
  })
})
