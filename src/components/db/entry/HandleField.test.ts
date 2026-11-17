import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setEntryHandle, setEntryHandleSync, type EffectiveEntry } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import HandleField from './HandleField.vue'

vi.mock('@/api/world')

function entryWith(handle: string): EffectiveEntry {
  return { id: 'e1', typeId: 't1', handle, name: '', handleSync: false, source: 'own', createdAt: 1, updatedAt: 2 }
}

function mountField(props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(HandleField, {
    props: { entryId: 'e1', handle: 'Test', ...props },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  return { wrapper, toast: useToastStore() }
}

const input = (w: ReturnType<typeof mountField>['wrapper']) => w.find('input')

beforeEach(() => {
  vi.resetAllMocks()
})

describe('HandleField display', () => {
  it('shows the label, the @ prefix and the current handle', () => {
    const { wrapper } = mountField()
    expect(wrapper.find('label').text()).toBe('代號 Handle')
    expect(wrapper.find('.hf__at').text()).toBe('@')
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
  })

  it('shows the conflict marker and explanation when the handle conflicts', () => {
    const { wrapper } = mountField({ handleConflict: true })
    expect(wrapper.text()).toContain('代號衝突 Handle conflict')
    expect(wrapper.text()).toContain('群組有另一個條目使用相同代號，請改名')
    expect(mountField().wrapper.text()).not.toContain('代號衝突')
  })

  it('is read-only for group entries and does not save', async () => {
    const { wrapper } = mountField({ readonly: true })
    expect(input(wrapper).attributes('readonly')).toBeDefined()
    expect(wrapper.text()).toContain('代號由群組決定 The handle is set by the group')
    await input(wrapper).setValue('Other')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryHandle).not.toHaveBeenCalled()
  })
})

describe('HandleField commit', () => {
  it('saves a changed handle on blur, emits the entry and confirms', async () => {
    vi.mocked(setEntryHandle).mockResolvedValue(entryWith('Test2'))
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('  Test2  ')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryHandle).toHaveBeenCalledWith('e1', 'Test2')
    expect(wrapper.emitted('changed')?.[0]).toEqual([entryWith('Test2')])
    expect(toast.current).toMatchObject({ text: '代號已更新 Handle updated', kind: 'info' })
  })

  it('saves on Enter', async () => {
    vi.mocked(setEntryHandle).mockResolvedValue(entryWith('Test2'))
    const { wrapper } = mountField()
    await input(wrapper).setValue('Test2')
    await input(wrapper).trigger('keydown.enter')
    await flushPromises()
    expect(setEntryHandle).toHaveBeenCalledTimes(1)
  })

  it('normalizes to NFC before saving', async () => {
    vi.mocked(setEntryHandle).mockResolvedValue(entryWith('é'))
    const { wrapper } = mountField()
    await input(wrapper).setValue('é')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryHandle).toHaveBeenCalledWith('e1', 'é')
  })

  it('does not call the API when unchanged', async () => {
    const { wrapper } = mountField()
    await input(wrapper).setValue(' Test ')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryHandle).not.toHaveBeenCalled()
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
  })

  it('toasts and restores an invalid handle without calling the API', async () => {
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('Te​st')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ kind: 'error' })
    expect(setEntryHandle).not.toHaveBeenCalled()
    expect(input(wrapper).element).toHaveProperty('value', 'Test')

    await input(wrapper).setValue('a@b')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ kind: 'error' })
    expect(setEntryHandle).not.toHaveBeenCalled()
  })

  it('toasts and restores the stored text when saving fails', async () => {
    vi.mocked(setEntryHandle).mockRejectedValue({ code: 'invalid', message: '代號已被使用 Handle already in use' })
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('Taken')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用 Handle already in use', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('uses the generic message for an unknown failure', async () => {
    vi.mocked(setEntryHandle).mockRejectedValue(new Error('boom'))
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('Taken')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '操作失敗，請再試一次 Operation failed, please try again', kind: 'error' })
  })

  it('restores the stored text on Esc without calling the API', async () => {
    const { wrapper } = mountField()
    await input(wrapper).setValue('Other')
    await input(wrapper).trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryHandle).not.toHaveBeenCalled()
  })
})

const syncSwitch = (w: ReturnType<typeof mountField>['wrapper']) => w.find('[role="switch"]')
const isOn = (w: ReturnType<typeof mountField>['wrapper']) => (syncSwitch(w).element as HTMLInputElement).checked
// The switch is a checkbox: a click on a detached one does not fire change under jsdom, so set its value.
const flip = (w: ReturnType<typeof mountField>['wrapper']) => syncSwitch(w).setValue(!isOn(w))

describe('HandleField sync', () => {
  it('renders a switch with the bilingual label reflecting handleSync', () => {
    const { wrapper } = mountField({ handleSync: true })
    expect(isOn(wrapper)).toBe(true)
    expect(wrapper.text()).toContain('代號跟隨名稱 Handle follows name')
    expect(isOn(mountField().wrapper)).toBe(false)
  })

  it('disables the handle input while sync is on and shows the synced handle', () => {
    const { wrapper } = mountField({ handleSync: true, handle: 'Synced' })
    expect(input(wrapper).attributes('disabled')).toBeDefined()
    expect(input(wrapper).element).toHaveProperty('value', 'Synced')
  })

  it('toggles sync through setEntryHandleSync and updates the field', async () => {
    vi.mocked(setEntryHandleSync).mockResolvedValue({ entry: entryWith('Synced'), warning: null })
    const { wrapper } = mountField()
    await flip(wrapper)
    await flushPromises()
    expect(setEntryHandleSync).toHaveBeenCalledWith('e1', true)
    expect(wrapper.emitted('changed')?.[0]).toEqual([entryWith('Synced')])
    expect(input(wrapper).element).toHaveProperty('value', 'Synced')
  })

  it('shows the warning as one toast and reverts to the stored handle', async () => {
    vi.mocked(setEntryHandleSync).mockResolvedValue({ entry: entryWith('Test'), warning: '代號已被使用，已改用備用代號' })
    const { wrapper, toast } = mountField({ handle: 'Test' })
    await input(wrapper).setValue('Typed')
    await flip(wrapper)
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用，已改用備用代號', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
    expect(input(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('is read-only for group entries: switch is disabled and nothing is sent', async () => {
    const { wrapper } = mountField({ readonly: true })
    expect(syncSwitch(wrapper).attributes('disabled')).toBeDefined()
    await flip(wrapper)
    await flushPromises()
    expect(setEntryHandleSync).not.toHaveBeenCalled()
  })
})

describe('HandleField failures', () => {
  it('flags the field and reverts when the handle is in use', async () => {
    vi.mocked(setEntryHandle).mockRejectedValue({ code: 'invalid', message: '代號已被使用 Handle already in use' })
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('Taken')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用 Handle already in use', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', 'Test')
    expect(input(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('clears the invalid flag when the user edits again', async () => {
    vi.mocked(setEntryHandle).mockRejectedValue({ code: 'invalid', message: '代號已被使用 Handle already in use' })
    const { wrapper } = mountField()
    await input(wrapper).setValue('Taken')
    await input(wrapper).trigger('blur')
    await flushPromises()
    await input(wrapper).setValue('Free')
    expect(input(wrapper).attributes('aria-invalid')).toBeUndefined()
  })
})
