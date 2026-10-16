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

function group(overrides: Partial<GroupRecord>): GroupRecord {
  return { id: 'g1', path: '/home/me/World', name: '世界觀', lastOpened: 0, projectCount: 0, missing: false, ...overrides }
}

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
const primary = () => document.querySelector('.nl-btn--primary') as HTMLButtonElement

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
    const items = [...document.querySelectorAll<HTMLElement>('section button:not(:disabled), section input')]
    const last = items[items.length - 1]
    last.focus()
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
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

describe('NewProjectDialog fields', () => {
  it('prefills the location from the default projects folder setting', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    setup()
    await flushPromises()
    expect(getSetting).toHaveBeenCalledWith('defaultProjectsFolder')
    expect(byId('np-location')?.value).toBe('/home/me/Novelink')
  })

  it('ignores a malformed setting', async () => {
    vi.mocked(getSetting).mockResolvedValue('not json')
    setup()
    await flushPromises()
    expect(byId('np-location')?.value).toBe('')
  })

  it('ignores a failing setting read', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('boom'))
    setup()
    await flushPromises()
    expect(byId('np-location')?.value).toBe('')
  })

  it('sets the location from Browse', async () => {
    vi.mocked(pickFolder).mockResolvedValue('/picked')
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('.nl-newproj__row button').trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('選擇位置')
    expect(byId('np-location')?.value).toBe('/picked')
  })

  it('keeps the location when Browse is cancelled', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('.nl-newproj__row button').trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/home/me/Novelink')
  })

  it('shows the resulting folder path under Location', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('#np-name').setValue('我的 小說/草稿')
    expect(wrapper.find('#np-location-msg').text()).toBe('/home/me/Novelink/我的 小說-草稿')
    expect(byId('np-location')?.getAttribute('aria-describedby')).toBe('np-location-msg')
  })

  it('offers only non-missing groups in the group select', () => {
    const groups = [group({ id: 'g1', name: '世界觀' }), group({ id: 'g2', name: '舊群組', missing: true })]
    const { wrapper } = setup({ groups })
    const options = wrapper.findAll('#np-group option').map((o) => o.attributes('value'))
    expect(options).toEqual(['', 'g1'])
  })

  it('hides the group select and template in group mode', async () => {
    const { wrapper } = setup()
    expect(wrapper.find('#np-group').exists()).toBe(true)
    expect(wrapper.find('.nl-newproj__cards').exists()).toBe(true)
    await wrapper.findAll('[role="radio"]')[1].trigger('click')
    expect(wrapper.find('#np-group').exists()).toBe(false)
    expect(wrapper.find('.nl-newproj__cards').exists()).toBe(false)
  })
})

describe('NewProjectDialog validation', () => {
  it('shows the name error for a blank name and marks the field invalid', async () => {
    const { wrapper } = setup()
    await wrapper.find('#np-name').setValue('   ')
    const input = byId('np-name')!
    expect(wrapper.find('#np-name-msg').text()).toContain('請輸入名稱')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe('np-name-msg')
  })

  it('shows the location error when no location is set', async () => {
    const { wrapper } = setup()
    await wrapper.find('#np-name').setValue('新專案')
    expect(wrapper.find('#np-location-msg').text()).toContain('請選擇位置')
    expect(byId('np-location')?.getAttribute('aria-invalid')).toBe('true')
  })

  it('disables the primary button until the form is valid', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    const { wrapper } = setup()
    await flushPromises()
    expect(primary().disabled).toBe(true)
    await wrapper.find('#np-name').setValue('新專案')
    expect(primary().disabled).toBe(false)
    expect(primary().textContent).toContain('建立專案')
  })

  it('has exactly one primary button', () => {
    setup()
    expect(document.querySelectorAll('.nl-btn--primary')).toHaveLength(1)
  })
})
