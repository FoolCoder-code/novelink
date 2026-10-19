import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import LaneMenu, { type LaneOption } from './LaneMenu.vue'

const lanes: LaneOption[] = [
  { key: 'l1', name: '主線', origin: 'own', shape: 'circle', color: null },
  { key: 'l2', name: '林默', origin: 'own', shape: 'hexagon', color: 'entity-faction' },
  { key: 'g1', name: '群組線', origin: 'group', shape: 'diamond', color: 'entity-item' },
]

function mountMenu(hidden: string[] = []) {
  return mount(LaneMenu, { props: { lanes, hidden }, attachTo: document.body })
}

beforeEach(() => setActivePinia(createPinia()))

afterEach(() => {
  document.body.innerHTML = ''
})

describe('LaneMenu', () => {
  it('shows how many lanes are visible in the toggle', () => {
    const wrapper = mountMenu(['l2'])
    expect(wrapper.find('.lm__toggle').text()).toContain('2/3')
  })

  it('opens and closes the panel from the toggle and from an outside click', async () => {
    const wrapper = mountMenu()
    expect(wrapper.find('.lm__panel').exists()).toBe(false)
    await wrapper.find('.lm__toggle').trigger('click')
    expect(wrapper.find('.lm__toggle').attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('.lm__panel').exists()).toBe(true)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.lm__panel').exists()).toBe(false)
  })

  it('emits toggle for a lane checkbox and reflects hidden lanes', async () => {
    const wrapper = mountMenu(['l2'])
    await wrapper.find('.lm__toggle').trigger('click')
    const boxes = wrapper.findAll('input[type="checkbox"]')
    expect(boxes.map((b) => (b.element as HTMLInputElement).checked)).toEqual([true, false, true])
    await boxes[1].trigger('change')
    expect(wrapper.emitted('toggle')).toEqual([['l2']])
  })

  it('renames an own lane on change and ignores the group lane for editing', async () => {
    const wrapper = mountMenu()
    await wrapper.find('.lm__toggle').trigger('click')
    const names = wrapper.findAll('.lm__name')
    expect(names).toHaveLength(2)
    await names[0].setValue('卷一')
    expect(wrapper.emitted('rename')).toEqual([['l1', '卷一']])
    expect(wrapper.findAll('.lm__text').map((t) => t.text())).toEqual(['群組線'])
  })

  it('moves and removes own lanes, and disables moving past the first and last own lane', async () => {
    const wrapper = mountMenu()
    await wrapper.find('.lm__toggle').trigger('click')
    const item = (name: string) =>
      wrapper.findAll('.lm__item').find((li) => (li.find('.lm__name').element as HTMLInputElement).value === name)!
    const up = (name: string) => item(name).find(`button[aria-label^="上移 ${name}"]`)
    expect(item('主線').find('button[aria-label^="上移 主線"]').attributes('aria-disabled')).toBe('true')
    expect(item('林默').find('button[aria-label^="下移 林默"]').attributes('aria-disabled')).toBe('true')
    await item('主線').find('button[aria-label^="下移 主線"]').trigger('click')
    expect(wrapper.emitted('move')).toEqual([['l1', 1]])
    await up('林默').trigger('click')
    expect(wrapper.emitted('move')).toEqual([['l1', 1], ['l2', -1]])
    await item('林默').find('button[aria-label^="刪除 林默"]').trigger('click')
    expect(wrapper.emitted('remove')).toEqual([['l2']])
  })

  it('dims the edit controls of group lanes, says why, and does not emit for them', async () => {
    const wrapper = mountMenu()
    await wrapper.find('.lm__toggle').trigger('click')
    const groupItem = wrapper.findAll('.lm__item')[2]
    const buttons = groupItem.findAll('button')
    expect(buttons).toHaveLength(3)
    for (const button of buttons) {
      expect(button.attributes('aria-disabled')).toBe('true')
      expect(button.attributes('disabled')).toBeUndefined()
      const tip = document.getElementById(button.attributes('aria-describedby')!)
      expect(tip?.textContent).toContain('群組軌道不能在專案中移動或刪除')
    }
    await buttons[0].trigger('click')
    await buttons[2].trigger('click')
    expect(wrapper.emitted('move')).toBeUndefined()
    expect(wrapper.emitted('remove')).toBeUndefined()
    expect(groupItem.text()).toContain('群組 Group')
  })

  it('draws each lane with its own shape and color', async () => {
    const wrapper = mountMenu()
    await wrapper.find('.lm__toggle').trigger('click')
    const marks = wrapper.findAll('.lm__show svg, .lm__show .lane-mark')
    expect(marks).toHaveLength(3)
    expect(marks[1].find('polygon').exists()).toBe(true)
    expect(marks[2].find('polygon').exists()).toBe(true)
  })

  it('offers edit for own lanes only and emits its key', async () => {
    const wrapper = mountMenu()
    await wrapper.find('.lm__toggle').trigger('click')
    await wrapper.find('[aria-label^="編輯 林默"]').trigger('click')
    expect(wrapper.emitted('edit')).toEqual([['l2']])
    expect(wrapper.find('[aria-label^="編輯 群組線"]').exists()).toBe(false)
  })
})
