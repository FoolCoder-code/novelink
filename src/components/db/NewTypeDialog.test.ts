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
