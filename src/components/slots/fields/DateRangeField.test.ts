import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import DateRangeField from './DateRangeField.vue'

describe('DateRangeField', () => {
  it('shows the range read-only, start and end to the precision', () => {
    const wrapper = mount(DateRangeField, {
      props: {
        inputId: 'when',
        options: {},
        modelValue: {
          start: { year: 417, month: 3, day: 2, hour: null },
          end: { year: 418, month: null, day: null, hour: null },
          precision: 'day',
        },
      },
    })
    expect(wrapper.text()).toBe('Y417-03-02 – Y418')
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('shows nothing when the range is not set', () => {
    const wrapper = mount(DateRangeField, {
      props: { inputId: 'when', options: {}, modelValue: null },
    })
    expect(wrapper.text()).toBe('')
  })
})
