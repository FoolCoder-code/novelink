import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { inheritEntryRelations, previewRestoreEntryRelations, restoreEntryRelations } from '@/api/timeline'
import { useConfirmStore } from '@/stores/confirm'
import { useToastStore } from '@/stores/toast'
import RelationInheritActions from './RelationInheritActions.vue'

vi.mock('@/api/timeline')

function mountActions(inherited: boolean) {
  return mount(RelationInheritActions, { props: { entryId: 'e1', inherited } })
}

describe('RelationInheritActions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('shows the inherited tag and a restore button when the relations are inherited', () => {
    const wrapper = mountActions(true)
    expect(wrapper.find('.rt__inherited').text()).toContain('已繼承')
    expect(wrapper.find('.rt__restore').exists()).toBe(true)
    expect(wrapper.find('.rt__inherit').exists()).toBe(false)
    expect(wrapper.find('.rt__help').exists()).toBe(false)
  })

  it('offers inherit with the help line when the relations are not inherited', () => {
    const wrapper = mountActions(false)
    expect(wrapper.find('.rt__inherited').exists()).toBe(false)
    expect(wrapper.find('.rt__inherit').text()).toContain('繼承此條目的關係與稱呼')
    expect(wrapper.find('.rt__help').text()).toContain('稱呼請在群組頁面或繼承後設定')
  })

  it('inherits and reports the change', async () => {
    vi.mocked(inheritEntryRelations).mockResolvedValue(true)
    const wrapper = mountActions(false)
    await wrapper.find('.rt__inherit').trigger('click')
    await flushPromises()
    expect(inheritEntryRelations).toHaveBeenCalledWith('e1')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('reports a failed inherit to the toast and emits nothing', async () => {
    const error = new Error('locked')
    vi.mocked(inheritEntryRelations).mockRejectedValue(error)
    const toast = useToastStore()
    const spy = vi.spyOn(toast, 'pushError')
    const wrapper = mountActions(false)
    await wrapper.find('.rt__inherit').trigger('click')
    await flushPromises()
    expect(spy).toHaveBeenCalledWith(error)
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('restores only after the confirm, and names the count of removed relations', async () => {
    vi.mocked(previewRestoreEntryRelations).mockResolvedValue(3)
    vi.mocked(restoreEntryRelations).mockResolvedValue(true)
    const confirm = useConfirmStore()
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const wrapper = mountActions(true)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(ask.mock.calls[0][0].text).toContain('3 條')
    expect(restoreEntryRelations).toHaveBeenCalledWith('e1')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('leaves the relations alone when the restore confirm is declined', async () => {
    vi.mocked(previewRestoreEntryRelations).mockResolvedValue(0)
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(false)
    const wrapper = mountActions(true)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(restoreEntryRelations).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
})
