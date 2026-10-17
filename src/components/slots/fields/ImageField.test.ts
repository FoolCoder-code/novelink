import { createPinia, setActivePinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import ImageField from './ImageField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

const placeholderStub = defineComponent({
  name: 'ImagePlaceholder',
  props: {
    label: String,
    src: { type: String, default: null },
    width: Number,
    height: Number,
    radius: String,
    disabled: Boolean,
  },
  emits: ['select'],
  setup: () => () => h('span', { class: 'placeholder-stub' }),
})

type Wrapper = VueWrapper<InstanceType<typeof ImageField>>
const mounted: Wrapper[] = []

function mountField(
  modelValue: string | string[] | null,
  flags: { multiple?: boolean; disabled?: boolean; invalid?: boolean; ariaLabel?: string } = {},
): Wrapper {
  const wrapper = mount(ImageField, {
    attachTo: document.body,
    props: {
      modelValue,
      options: { multiple: flags.multiple ?? false },
      inputId: 'portrait',
      disabled: flags.disabled,
      invalid: flags.invalid,
      ariaLabel: flags.ariaLabel,
    },
    global: { stubs: { ImagePlaceholder: placeholderStub } },
  })
  mounted.push(wrapper)
  return wrapper
}

function emitted(wrapper: Wrapper) {
  return wrapper.emitted('update:modelValue') ?? []
}

function placeholders(wrapper: Wrapper) {
  return wrapper.findAllComponents({ name: 'ImagePlaceholder' })
}

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
})

describe('ImageField', () => {
  it('renders a disabled empty placeholder with help text when there is no image', () => {
    const wrapper = mountField(null)
    expect(placeholders(wrapper)).toHaveLength(1)
    expect(placeholders(wrapper)[0].props('disabled')).toBe(true)
    expect(wrapper.text()).toContain('圖片匯入尚未支援')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('keeps the input id on a focusable element in the empty state', () => {
    const wrapper = mountField(null)
    const target = wrapper.get('#portrait')
    expect(target.attributes('tabindex')).toBe('0')
    expect(target.attributes('aria-describedby')).toBe('portrait-help')
  })

  it('labels a single image with its file name and removes it to null', async () => {
    const wrapper = mountField('assets/hero.png')
    expect(placeholders(wrapper)[0].props('label')).toBe('hero.png')
    await wrapper.get('button[aria-label="移除圖片 Remove image hero.png"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[null]])
  })

  it('takes the file name from Windows paths', () => {
    const wrapper = mountField('C:\\imgs\\hero.png')
    expect(placeholders(wrapper)[0].props('label')).toBe('hero.png')
  })

  it('shows every image in multiple mode and removes one from the list', async () => {
    const wrapper = mountField(['a/one.png', 'b\\two.jpg'], { multiple: true })
    expect(placeholders(wrapper).map((item) => item.props('label'))).toEqual(['one.png', 'two.jpg'])
    await wrapper.get('button[aria-label="移除圖片 Remove image two.jpg"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[['a/one.png']]])
  })

  it('does not render an add button', () => {
    const wrapper = mountField(['a/one.png'], { multiple: true })
    expect(wrapper.findAll('button').map((button) => button.attributes('aria-label'))).toEqual([
      '移除圖片 Remove image one.png',
    ])
  })

  it('hides remove buttons when disabled', () => {
    const wrapper = mountField(['a/one.png'], { multiple: true, disabled: true })
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('puts the input id on the first remove button and marks it invalid', () => {
    const wrapper = mountField(['a/one.png', 'a/two.png'], { multiple: true, invalid: true })
    const first = wrapper.get('#portrait')
    expect(first.attributes('aria-label')).toBe('移除圖片 Remove image one.png')
    expect(first.attributes('aria-invalid')).toBe('true')
    expect(wrapper.findAll('#portrait')).toHaveLength(1)
  })

  it('applies ariaLabel to the empty-state focus target only when provided', () => {
    expect(mountField(null, { ariaLabel: '肖像 Portrait' }).get('#portrait').attributes('aria-label')).toBe(
      '肖像 Portrait',
    )
    expect(mountField(null).get('#portrait').attributes('aria-label')).toBeUndefined()
  })
})
