import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearEntryNameOverride, setEntryName, setEntryNameOverride, type EffectiveEntry } from '@/api/world'
import type { SessionInfo } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import NameField from './NameField.vue'

vi.mock('@/api/world')

function entryWith(name: string): EffectiveEntry {
  return { id: 'e1', typeId: 't1', handle: 'Test', name, handleSync: false, source: 'own', createdAt: 1, updatedAt: 2 }
}

function mountField(props: Record<string, unknown> = {}, session?: Partial<SessionInfo>) {
  const pinia = createPinia()
  setActivePinia(pinia)
  if (session) useSessionStore().info = session as SessionInfo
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

  it('shows no override affordance for an own entry', () => {
    const { wrapper } = mountField({ source: 'own' })
    expect(input(wrapper).attributes('readonly')).toBeUndefined()
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('puts the origin indicator below the label with the button right beside it', () => {
    const { wrapper } = mountField({ source: 'overridden', name: '別名' })
    expect(wrapper.find('.nf__head').find('.ob').exists()).toBe(false)
    const row = wrapper.find('.nf__state')
    expect(row.element.children[0].classList).toContain('ob')
    expect(row.element.children[1].tagName).toBe('BUTTON')
    expect(wrapper.find('.nf__head').element.nextElementSibling).toBe(row.element)
  })

  it('marks the project view badge current for an own name and the group badge gray for a group name', () => {
    const { wrapper } = mountField({ source: 'own' })
    expect(wrapper.find('.ob--project.ob--current .ob__text').text()).toBe('專案 Project')
    const grayGroup = mountField({ source: 'group' }).wrapper
    expect(grayGroup.find('.ob--group').classes()).not.toContain('ob--current')
  })

  it('marks the group view badge current for an own name', () => {
    const { wrapper } = mountField({ source: 'own' }, { kind: 'group' })
    expect(wrapper.find('.ob--group.ob--current .ob__text').text()).toBe('群組 Group')
  })

  it('shows the group name read-only with an override button for a group entry', async () => {
    const { wrapper } = mountField({ source: 'group' })
    expect(input(wrapper).attributes('readonly')).toBeDefined()
    expect(wrapper.find('.ob--group .ob__text').text()).toBe('群組 Group')
    await input(wrapper).setValue('Other')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryName).not.toHaveBeenCalled()
    expect(setEntryNameOverride).not.toHaveBeenCalled()
  })

  it('overrides a group entry on click and emits the overridden entry', async () => {
    vi.mocked(setEntryNameOverride).mockResolvedValue({ ...entryWith('林默'), source: 'overridden' })
    const { wrapper } = mountField({ source: 'group' })
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(setEntryNameOverride).toHaveBeenCalledWith('e1', '林默')
    expect(wrapper.emitted('changed')?.[0]).toEqual([{ ...entryWith('林默'), source: 'overridden' }, null])
    expect(setEntryName).not.toHaveBeenCalled()
  })

  it('writes an overridden name through the override and never renames the group', async () => {
    vi.mocked(setEntryNameOverride).mockResolvedValue({ ...entryWith('別名'), source: 'overridden' })
    const { wrapper } = mountField({ source: 'overridden' })
    await input(wrapper).setValue('  別名 ')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(setEntryNameOverride).toHaveBeenCalledWith('e1', '別名')
    expect(setEntryName).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')?.[0]?.[0]).toMatchObject({ name: '別名', source: 'overridden' })
  })

  it('reverts an overridden name to the group name on click', async () => {
    vi.mocked(clearEntryNameOverride).mockResolvedValue({ ...entryWith('群組名'), source: 'group' })
    const { wrapper } = mountField({ source: 'overridden', name: '別名' })
    expect(wrapper.find('.ob--overridden .ob__text').text()).toBe('已覆寫 Overridden')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(clearEntryNameOverride).toHaveBeenCalledWith('e1')
    expect(input(wrapper).element).toHaveProperty('value', '群組名')
    expect(wrapper.emitted('changed')?.[0]).toEqual([{ ...entryWith('群組名'), source: 'group' }, null])
  })

  it('shows the refused override as a toast and keeps the stored name', async () => {
    vi.mocked(setEntryNameOverride).mockRejectedValue({ code: 'invalid', message: '名稱不可為空 Name is empty' })
    const { wrapper, toast } = mountField({ source: 'overridden', name: '別名' })
    await input(wrapper).setValue('   ')
    await input(wrapper).trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '名稱不可為空 Name is empty', kind: 'error' })
    expect(input(wrapper).element).toHaveProperty('value', '別名')
    expect(input(wrapper).attributes('aria-invalid')).toBe('true')
  })
})
