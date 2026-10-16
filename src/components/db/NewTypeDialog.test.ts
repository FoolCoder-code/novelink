import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import NewTypeDialog from './NewTypeDialog.vue'

const mounted: VueWrapper[] = []

function setup(open = true) {
  const wrapper = mount(NewTypeDialog, { props: { open }, attachTo: document.body })
  mounted.push(wrapper)
  return wrapper
}

const nameInput = () => document.getElementById('nt-name') as HTMLInputElement
const buttonWith = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement
const shapeOptions = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-labelledby="nt-shape-label"] [role="radio"]')]
const colorOptions = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-labelledby="nt-color-label"] [role="radio"]')]
const preview = () => document.querySelector('.nl-newtype__preview-row')!
const checked = (buttons: HTMLButtonElement[]) => buttons.find((b) => b.getAttribute('aria-checked') === 'true')

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

describe('NewTypeDialog shell', () => {
  it('renders nothing when closed', () => {
    setup(false)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('renders a modal dialog named by its heading', () => {
    setup()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelId = dialog.getAttribute('aria-labelledby')!
    expect(document.getElementById(labelId)?.textContent).toContain('新增類型 New type')
  })

  it('focuses the name field on open', async () => {
    setup(false)
    await mounted[0].setProps({ open: true })
    await flushPromises()
    expect(document.activeElement).toBe(nameInput())
  })

  it('emits close on Escape, Cancel and backdrop click', async () => {
    const wrapper = setup()
    await wrapper.find('.nl-newtype').trigger('keydown', { key: 'Escape' })
    await buttonWith('取消').click()
    await wrapper.find('.nl-newtype-scrim').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(3)
  })

  it('does not emit close when the click lands inside the dialog', async () => {
    const wrapper = setup()
    await wrapper.find('.nl-newtype').trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('returns focus to the previously focused element on close', async () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const wrapper = setup(false)
    await wrapper.setProps({ open: true })
    await flushPromises()
    await wrapper.setProps({ open: false })
    await flushPromises()
    expect(document.activeElement).toBe(opener)
  })

  it('resets the form every time it opens', async () => {
    const wrapper = setup()
    nameInput().value = '勇者'
    nameInput().dispatchEvent(new Event('input'))
    await flushPromises()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(nameInput().value).toBe('')
  })
})

describe('NewTypeDialog pickers', () => {
  it('starts with circle shape and the first color token checked', () => {
    setup()
    expect(checked(shapeOptions())?.textContent).toContain('Circle')
    expect(checked(colorOptions())?.textContent).toContain('角色色')
  })

  it('selects a shape on click and updates the preview glyph', async () => {
    setup()
    shapeOptions()[1].click()
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Diamond')
    expect(preview().querySelector('polygon')).not.toBeNull()
    expect(preview().querySelector('circle')).toBeNull()
  })

  it('moves the shape selection with arrow keys and keeps roving tabindex', async () => {
    setup()
    shapeOptions()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Diamond')
    expect(document.activeElement).toBe(shapeOptions()[1])
    expect(shapeOptions().map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1, -1])
    shapeOptions()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    shapeOptions()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Rounded square')
  })

  it('selects a color on click and moves with arrow keys', async () => {
    setup()
    colorOptions()[4].click()
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('事件色')
    colorOptions()[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('角色色')
    expect(document.activeElement).toBe(colorOptions()[0])
    expect(colorOptions().map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1])
  })

  it('updates the preview text as the name is typed', async () => {
    setup()
    nameInput().value = '  魔王  '
    nameInput().dispatchEvent(new Event('input'))
    await flushPromises()
    expect(preview().textContent).toContain('魔王')
  })

  it('resets shape and color on reopen', async () => {
    const wrapper = setup()
    shapeOptions()[2].click()
    colorOptions()[3].click()
    await flushPromises()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Circle')
    expect(checked(colorOptions())?.textContent).toContain('角色色')
  })
})
