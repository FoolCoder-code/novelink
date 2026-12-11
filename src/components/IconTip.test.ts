import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import IconTip from './IconTip.vue'

const Host = defineComponent({
  render: () =>
    h('div', [
      h(IconTip),
      h('button', { id: 'icon', 'aria-label': '刪除' }, [h('svg')]),
      h('button', { id: 'text', 'aria-label': '儲存' }, '儲存'),
      h('div', { class: 'nl-hovertip' }, [h('button', { id: 'owned', 'aria-label': '自有' }, [h('svg')])]),
      h('span', { id: 'clip', 'data-tip-clipped': '', style: 'display:block' }, '很長的欄位名稱'),
    ]),
})

let wrapper: ReturnType<typeof mount>

beforeEach(() => {
  vi.useFakeTimers()
  wrapper = mount(Host, { attachTo: document.body })
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
})

function hover(id: string) {
  document.getElementById(id)!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
}
const tip = () => document.querySelector('[role="tooltip"]')

describe('IconTip', () => {
  it('shows the aria-label of an icon-only button after the delay, and hides on leave', async () => {
    hover('icon')
    vi.advanceTimersByTime(300)
    expect(tip()).toBeNull()
    await vi.advanceTimersByTimeAsync(100)
    expect(tip()?.textContent).toBe('刪除')
    document.getElementById('icon')!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(tip()).toBeNull()
  })

  it('skips buttons with visible text and anything inside a HoverTip', async () => {
    hover('text')
    hover('owned')
    await vi.advanceTimersByTimeAsync(500)
    expect(tip()).toBeNull()
  })

  it('shows a clipped element only while it is cut off', async () => {
    const clip = document.getElementById('clip')!
    hover('clip')
    await vi.advanceTimersByTimeAsync(500)
    expect(tip()).toBeNull()
    Object.defineProperty(clip, 'scrollWidth', { configurable: true, value: 120 })
    Object.defineProperty(clip, 'clientWidth', { configurable: true, value: 40 })
    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    hover('clip')
    await vi.advanceTimersByTimeAsync(500)
    expect(tip()?.textContent).toBe('很長的欄位名稱')
  })
})
