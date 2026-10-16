import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickFolder } from '@/api/dialog'
import { getSetting, type GroupRecord } from '@/api/registry'
import { useSessionStore } from '@/stores/session'
import NewProjectDialog from './NewProjectDialog.vue'

vi.mock('@/api/dialog')
vi.mock('@/api/registry')
vi.mock('@/api/session')

type Props = { open: boolean; groups: GroupRecord[] }
const mounted: VueWrapper[] = []

function setup(props: Partial<Props> = {}) {
  const pinia: Pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(NewProjectDialog, {
    props: { open: true, groups: [], ...props },
    attachTo: document.body,
    global: { plugins: [pinia] },
  })
  mounted.push(wrapper)
  const session = useSessionStore()
  return { wrapper, session }
}

const byId = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T | null
const buttonWith = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement

beforeEach(() => {
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(pickFolder).mockResolvedValue(null)
})

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

describe('NewProjectDialog shell', () => {
  it('renders nothing when closed', () => {
    setup({ open: false })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('renders a modal dialog named by its heading', () => {
    setup()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelId = dialog.getAttribute('aria-labelledby')!
    expect(document.getElementById(labelId)?.textContent).toContain('新增專案')
  })

  it('focuses the name field on open', async () => {
    setup()
    await flushPromises()
    expect(document.activeElement).toBe(byId('np-name'))
  })

  it('emits close on Esc, backdrop click and Cancel', async () => {
    const { wrapper } = setup()
    await wrapper.find('section').trigger('keydown', { key: 'Escape' })
    await wrapper.find('.nl-newproj-scrim').trigger('click')
    buttonWith('取消').click()
    expect(wrapper.emitted('close')).toHaveLength(3)
  })

  it('does not emit close when clicking inside the dialog', async () => {
    const { wrapper } = setup()
    await wrapper.find('.nl-newproj__title').trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('keeps Tab inside the dialog', async () => {
    setup()
    const items = [...document.querySelectorAll<HTMLElement>('section button, section input')]
    const last = items[items.length - 1]
    last.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    last.dispatchEvent(tab)
    expect(document.activeElement).toBe(items[0])
  })

  it('returns focus to the previously focused element on close', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const { wrapper } = setup({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(document.activeElement).toBe(byId('np-name'))
    await wrapper.setProps({ open: false })
    expect(document.activeElement).toBe(trigger)
  })

  it('switches between project and group with the kind toggle', async () => {
    const { wrapper } = setup()
    const radios = wrapper.findAll('[role="radio"]')
    expect(radios[0].attributes('aria-checked')).toBe('true')
    await radios[1].trigger('click')
    expect(radios[1].attributes('aria-checked')).toBe('true')
    expect(radios[0].attributes('aria-checked')).toBe('false')
    expect(wrapper.find('.nl-newproj__title').text()).toContain('新增群組')
    expect(wrapper.find('label[for="np-name"]').text()).toContain('群組名稱')
  })
})
