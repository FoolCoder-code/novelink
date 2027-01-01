import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ItemRow from './ItemRow.vue'

describe('ItemRow', () => {
  it('shows the name and the value at the right', () => {
    const w = mount(ItemRow, { props: { name: '第 1 章', end: '1,204' } })
    expect(w.get('.nl-item__name').text()).toBe('第 1 章')
    expect(w.get('.nl-item__end').text()).toBe('1,204')
  })

  it('marks the selected row with aria-selected and leaves the state off when not asked', () => {
    expect(mount(ItemRow, { props: { name: 'a', selected: true }, attrs: { role: 'option' } }).get('.nl-item').attributes('aria-selected')).toBe('true')
    expect(mount(ItemRow, { props: { name: 'a', selected: false } }).get('.nl-item').attributes('aria-selected')).toBe('false')
    expect(mount(ItemRow, { props: { name: 'a' } }).get('.nl-item').attributes('aria-selected')).toBeUndefined()
  })

  it('renders as the element asked for and passes other attributes to it', () => {
    const w = mount(ItemRow, { props: { name: 'a', as: 'a' }, attrs: { href: '#/x' } })
    expect(w.get('a.nl-item').attributes('href')).toBe('#/x')
  })

  it('is keyboard focusable as a plain row, and describes itself with its tip', () => {
    const w = mount(ItemRow, { props: { name: 'a', tip: 'a|b' } })
    const row = w.get('.nl-item')
    expect(row.attributes('tabindex')).toBe('0')
    // The tip lives on the body.
    const id = row.attributes('aria-describedby')
    expect(document.querySelector(`[id="${id}"][role="tooltip"]`)).not.toBeNull()
    w.unmount()
  })

  it('leaves the tab order to a list that keeps one stop', () => {
    expect(mount(ItemRow, { props: { name: 'a' }, attrs: { tabindex: -1 } }).get('.nl-item').attributes('tabindex')).toBe('-1')
  })

  it('takes a field in place of the name and gives out its own element', () => {
    const w = mount(ItemRow, { props: { name: 'a', end: '3' }, slots: { name: '<input />' } })
    expect(w.find('.nl-item__name').exists()).toBe(false)
    expect(w.find('.nl-item input').exists()).toBe(true)
    expect((w.vm as unknown as { row: HTMLElement }).row).toBe(w.get('.nl-item').element)
  })

  it('takes a leading mark', () => {
    const w = mount(ItemRow, { props: { name: 'a' }, slots: { leading: '<i class="mark" />' } })
    expect(w.find('.mark').exists()).toBe(true)
  })
})
