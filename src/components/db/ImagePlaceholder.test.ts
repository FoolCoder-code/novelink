import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ImagePlaceholder from './ImagePlaceholder.vue'

describe('ImagePlaceholder', () => {
  it('sets size and radius custom properties with defaults', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '封面 Cover' } })
    const root = wrapper.find('.nl-img')
    expect(root.attributes('style')).toContain('--w: 200px')
    expect(root.attributes('style')).toContain('--h: 110px')
    expect(root.attributes('style')).toContain('--r: var(--radius-md)')
  })

  it('takes size and radius from props', () => {
    const wrapper = mount(ImagePlaceholder, {
      props: { label: '圖片', width: 72, height: 72, radius: 'var(--radius-lg)' },
    })
    const style = wrapper.find('.nl-img').attributes('style')
    expect(style).toContain('--w: 72px')
    expect(style).toContain('--h: 72px')
    expect(style).toContain('--r: var(--radius-lg)')
  })

  it('renders a button with the label as aria-label and text', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '封面 Cover' } })
    const button = wrapper.find('button.nl-img-b')
    expect(button.attributes('aria-label')).toBe('封面 Cover')
    expect(wrapper.find('.nl-img-in').text()).toBe('封面 Cover')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('renders an img with alt when src is set', () => {
    const wrapper = mount(ImagePlaceholder, {
      props: { label: '肖像', src: '/a.png' },
    })
    const img = wrapper.find('img')
    expect(img.exists()).toBe(true)
    expect(img.attributes('alt')).toBe('肖像')
    expect(img.attributes('loading')).toBe('lazy')
    expect(wrapper.find('.nl-img--set').exists()).toBe(true)
    expect(wrapper.find('.nl-img-in').exists()).toBe(false)
  })

  it('falls back to the placeholder when the image fails to load', async () => {
    const wrapper = mount(ImagePlaceholder, {
      props: { label: '肖像', src: '/broken.png' },
    })
    await wrapper.find('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.nl-img-in').text()).toBe('肖像')
    expect(wrapper.find('.nl-img--set').exists()).toBe(false)
  })

  it('treats a null src as no image', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片', src: null } })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.nl-img-in').text()).toBe('圖片')
  })

  it('emits select on click', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' } })
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
  })

  it('emits select on Enter and Space', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' } })
    await wrapper.find('button').trigger('keydown', { key: 'Enter' })
    await wrapper.find('button').trigger('keydown', { key: ' ' })
    expect(wrapper.emitted('select')).toHaveLength(2)
  })

  it('does not emit select for other keys', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' } })
    await wrapper.find('button').trigger('keydown', { key: 'a' })
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('blocks select and sets aria-disabled when disabled', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片', disabled: true } })
    const button = wrapper.find('button')
    expect(button.attributes('aria-disabled')).toBe('true')
    await button.trigger('click')
    await button.trigger('keydown', { key: 'Enter' })
    await button.trigger('keydown', { key: ' ' })
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('keeps the disabled placeholder focusable', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片', disabled: true } })
    const button = wrapper.find('button')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('tabindex')).toBeUndefined()
  })

  it('omits aria-disabled when enabled', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' } })
    expect(wrapper.find('button').attributes('aria-disabled')).toBeUndefined()
  })
})
