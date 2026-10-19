import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import LaneAppearancePicker from './LaneAppearancePicker.vue'

beforeEach(() => setActivePinia(createPinia()))

function radio(wrapper: ReturnType<typeof mount>, name: string) {
  return wrapper.findAll('[role="radio"]').find((el) => el.text().startsWith(name))!
}

describe('LaneAppearancePicker', () => {
  it('starts on the default color when the lane has none', () => {
    const wrapper = mount(LaneAppearancePicker, { props: { shape: 'circle', color: null } })
    expect(radio(wrapper, '預設').attributes('aria-checked')).toBe('true')
  })

  it('picks a shape', async () => {
    const wrapper = mount(LaneAppearancePicker, { props: { shape: 'circle', color: null } })
    await radio(wrapper, '六邊形').trigger('click')
    expect(wrapper.emitted('update:shape')).toEqual([['hexagon']])
  })

  it('picks a palette color and returns to the default', async () => {
    const wrapper = mount(LaneAppearancePicker, { props: { shape: 'circle', color: 'entity-item' } })
    expect(radio(wrapper, '物品色').attributes('aria-checked')).toBe('true')
    await radio(wrapper, '事件色').trigger('click')
    await radio(wrapper, '預設').trigger('click')
    expect(wrapper.emitted('update:color')).toEqual([['entity-event'], [null]])
  })

  it('takes a custom hex from the color input', async () => {
    const wrapper = mount(LaneAppearancePicker, { props: { shape: 'circle', color: null } })
    const input = wrapper.find('input[type="color"]')
    await input.setValue('#112233')
    await input.trigger('input')
    expect(wrapper.emitted('update:color')?.at(-1)).toEqual(['#112233'])
  })

  it('shows a custom hex as the selected custom color', () => {
    const wrapper = mount(LaneAppearancePicker, { props: { shape: 'circle', color: '#abcdef' } })
    expect(wrapper.find('label[role="radio"]').attributes('aria-checked')).toBe('true')
  })
})
