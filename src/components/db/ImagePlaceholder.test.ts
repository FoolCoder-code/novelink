import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ImagePlaceholder from './ImagePlaceholder.vue'

const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/ImagePlaceholder.vue'), 'utf8')
const bundle = readFileSync(resolve(process.cwd(), 'src/styles/bundle.css'), 'utf8')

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

  it('describes the button with visually hidden state text', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '封面 Cover', stateText: '使用中 In use' } })
    const button = wrapper.get('button.nl-img-b')
    expect(button.attributes('aria-label')).toBe('封面 Cover')
    const describedBy = button.attributes('aria-describedby') ?? ''
    expect(describedBy).not.toBe('')
    expect(wrapper.get(`[id="${describedBy}"]`).text()).toBe('使用中 In use')
    expect(wrapper.get('.nl-img-in').text()).toBe('封面 Cover')
  })

  it('omits the state text and describedby when no stateText is given', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' } })
    expect(wrapper.find('button').attributes('aria-describedby')).toBeUndefined()
    expect(wrapper.find('.nl-img-sr').exists()).toBe(false)
  })

  it('keeps the state text out of the expanded box when an image is set', () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '封面', src: '/a.png', stateText: '找不到 Missing' } })
    expect(wrapper.find('img').attributes('alt')).toBe('封面')
    expect(wrapper.find('img').exists()).toBe(true)
    expect(wrapper.get('.nl-img-sr').text()).toBe('找不到 Missing')
  })

  it('hides the state text with a clip rule, not display none', () => {
    expect(sfc).toMatch(/\.nl-img-sr\s*\{[^}]*clip:\s*rect\(0 0 0 0\)/)
    expect(sfc).not.toMatch(/\.nl-img-sr\s*\{[^}]*display:\s*none/)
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

  it('blurs the button after a mouse click', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' }, attachTo: document.body })
    const button = wrapper.find('button').element as HTMLButtonElement
    button.focus()
    expect(document.activeElement).toBe(button)
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(document.activeElement).not.toBe(button)
    expect(wrapper.emitted('select')).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps focus after keyboard activation', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' }, attachTo: document.body })
    const button = wrapper.find('button').element as HTMLButtonElement
    button.focus()
    await wrapper.find('button').trigger('keydown', { key: 'Enter' })
    expect(document.activeElement).toBe(button)
    expect(wrapper.emitted('select')).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps focus for a click without mouse detail', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片' }, attachTo: document.body })
    const button = wrapper.find('button').element as HTMLButtonElement
    button.focus()
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    expect(document.activeElement).toBe(button)
    wrapper.unmount()
  })

  it('blurs a disabled placeholder after a mouse click without selecting', async () => {
    const wrapper = mount(ImagePlaceholder, { props: { label: '圖片', disabled: true }, attachTo: document.body })
    const button = wrapper.find('button').element as HTMLButtonElement
    button.focus()
    expect(document.activeElement).toBe(button)
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(document.activeElement).not.toBe(button)
    expect(wrapper.emitted('select')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('ImagePlaceholder CSS', () => {
  it('reuses the global collapse and expand rules', () => {
    expect(bundle).toContain('.nl-img-b{position:absolute;left:0;top:0;width:12px;height:12px')
    expect(bundle).toMatch(/\.nl-img:hover \.nl-img-b,\.nl-img:focus-within \.nl-img-b\{[^}]*width:var\(--w\)/)
  })

  it('removes the transition under prefers-reduced-motion', () => {
    expect(sfc).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.nl-img-b,\s*\.nl-img-in\s*\{\s*transition:\s*none/,
    )
  })

  it('keeps a visible focus ring and never removes the outline', () => {
    expect(sfc).toMatch(/\.nl-img-b:focus-visible\s*\{\s*outline:\s*2px solid var\(--focus-ring\)/)
    expect(sfc).not.toMatch(/outline:\s*none/)
  })
})
