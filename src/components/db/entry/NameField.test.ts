import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setEntryName, type EffectiveEntry } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import NameField from './NameField.vue'

vi.mock('@/api/world')

function entryWith(name: string): EffectiveEntry {
  return { id: 'e1', typeId: 't1', handle: 'Test', name, handleSync: false, source: 'own', createdAt: 1, updatedAt: 2 }
}

function mountField(props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(NameField, {
    props: { entryId: 'e1', name: '林默', ...props },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  return { wrapper, toast: useToastStore() }
}

const input = (w: ReturnType<typeof mountField>['wrapper']) => w.find('input')

beforeEach(() => {
  vi.resetAllMocks()
})

describe('NameField', () => {
  it('shows the bilingual label and the stored name', () => {
    const { wrapper } = mountField()
    expect(wrapper.find('label').text()).toBe('名稱 Name')
    expect(input(wrapper).element).toHaveProperty('value', '林默')
  })

  it('commits a trimmed name once on blur and emits the entry', async () => {
    vi.mocked(setEntryName).mockResolvedValue({ entry: entryWith('林默之'), warning: null })
    const { wrapper } = mountField()
    await input(wrapper).setValue('  林默之  ')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryName).toHaveBeenCalledTimes(1)
    expect(setEntryName).toHaveBeenCalledWith('e1', '林默之')
    expect(wrapper.emitted('changed')?.[0]).toEqual([entryWith('林默之'), null])
  })

  it('commits on Enter and skips the API when unchanged', async () => {
    vi.mocked(setEntryName).mockResolvedValue({ entry: entryWith('X'), warning: null })
    const { wrapper } = mountField()
    await input(wrapper).setValue('X')
    await input(wrapper).trigger('keydown.enter')
    await flushPromises()
    expect(setEntryName).toHaveBeenCalledTimes(1)

    const other = mountField().wrapper
    await input(other).trigger('blur')
    await flushPromises()
    expect(setEntryName).toHaveBeenCalledTimes(1)
  })

  it('shows the warning as one toast and keeps the saved name', async () => {
    vi.mocked(setEntryName).mockResolvedValue({ entry: entryWith('新名'), warning: '代號已被使用，已改用備用代號' })
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('新名')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用，已改用備用代號', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', '新名')
  })

  it('reverts to the stored name and marks the field invalid on failure', async () => {
    vi.mocked(setEntryName).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const { wrapper, toast } = mountField()
    await input(wrapper).setValue('Bad')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', '林默')
    expect(input(wrapper).attributes('aria-invalid')).toBe('true')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('does not commit when read-only', async () => {
    const { wrapper } = mountField({ readonly: true })
    expect(input(wrapper).attributes('readonly')).toBeDefined()
    await input(wrapper).setValue('Other')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryName).not.toHaveBeenCalled()
  })
})
