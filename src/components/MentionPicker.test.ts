import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { PickItem } from '@/mention/pickItems'
import MentionPicker from './MentionPicker.vue'

const ITEMS: PickItem[] = [
  { key: 'e1', label: '林默', detail: '@hero', text: '@hero', ref: { entryId: 'e1' } },
  { key: 'e2', label: '沈舟', detail: '@ann', text: '@ann', ref: { entryId: 'e2' } },
]

function mountPicker(active = 0) {
  return mount(MentionPicker, {
    props: {
      listId: 'in-mentions',
      optionId: (i: number) => `in-mention-${i}`,
      items: ITEMS,
      active,
      label: 'Mention entries',
      placement: { top: '44px', left: '0px' },
    },
  })
}

describe('MentionPicker', () => {
  it('renders a listbox with its label and placement', () => {
    const list = mountPicker().find('ul')
    expect(list.attributes('role')).toBe('listbox')
    expect(list.attributes('id')).toBe('in-mentions')
    expect(list.attributes('aria-label')).toBe('Mention entries')
    expect(list.attributes('style')).toContain('top: 44px')
  })

  it('renders one option per item, with the label and detail', () => {
    const options = mountPicker().findAll('li')
    expect(options.map((o) => o.find('span').text())).toEqual(['林默', '沈舟'])
    expect(options.map((o) => o.find('small').text())).toEqual(['@hero', '@ann'])
    expect(options[1].attributes('id')).toBe('in-mention-1')
  })

  it('marks only the active option as selected', () => {
    const options = mountPicker(1).findAll('li')
    expect(options.map((o) => o.attributes('aria-selected'))).toEqual(['false', 'true'])
    expect(options[1].classes()).toContain('is-active')
  })

  it('emits the picked item on mousedown', async () => {
    const wrapper = mountPicker()
    await wrapper.findAll('li')[1].trigger('mousedown')
    expect(wrapper.emitted('pick')?.[0]).toEqual([ITEMS[1]])
  })

  describe('scrolling the active option into view', () => {
    afterEach(() => {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    })

    it('brings the newly active option into view', async () => {
      const scroll = vi.fn()
      HTMLElement.prototype.scrollIntoView = scroll
      const wrapper = mountPicker(0)
      await wrapper.setProps({ active: 1 })
      await nextTick()
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    })

    it('does nothing when the layout has no scrollIntoView', async () => {
      const wrapper = mountPicker(0)
      await wrapper.setProps({ active: 1 })
      expect(wrapper.findAll('li')[1].classes()).toContain('is-active')
    })
  })
})
