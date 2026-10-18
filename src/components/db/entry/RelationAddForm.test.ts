import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useDbStore } from '@/stores/db'
import RelationAddForm from './RelationAddForm.vue'
import { useKindSuggest } from './useKindSuggest'

function mountForm(newKind = '', create = vi.fn().mockResolvedValue(true)) {
  const kinds = ref<string[]>([])
  const newKindRef = ref(newKind)
  const suggest = useKindSuggest('u', kinds, newKindRef)
  const wrapper = mount(RelationAddForm, {
    props: { uid: 'u', entryId: 'e1', selfName: '林默', suggest, newKind, invalid: null, dimmed: false, create },
  })
  return { wrapper, create, newKindRef }
}

describe('RelationAddForm', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.spyOn(useDbStore().lookup, 'search').mockResolvedValue([{ id: 'e3', name: '沈舟', typeId: 't-char' }])
  })

  it('asks for a kind and creates nothing without one', async () => {
    const { wrapper, create } = mountForm('')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('update:invalid')).toEqual([['newKind']])
    expect(create).not.toHaveBeenCalled()
  })

  it('asks for a target when none is picked', async () => {
    const { wrapper, create } = mountForm('隸屬')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('update:invalid')).toEqual([['target']])
    expect(create).not.toHaveBeenCalled()
  })

  it('creates an outgoing relation from this entry to the picked target and clears the kind', async () => {
    const { wrapper, create, newKindRef } = mountForm('隸屬')
    await wrapper.find('#u-target').setValue('沈')
    await new Promise((resolve) => setTimeout(resolve, 250))
    await flushPromises()
    await wrapper.find('[role="option"]').trigger('mousedown')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(create).toHaveBeenCalledWith('e1', 'e3', '隸屬', false)
    expect(newKindRef.value).toBe('')
  })

  it('flips the preview and the arrows when the direction is swapped', async () => {
    const { wrapper } = mountForm('隸屬')
    expect(wrapper.find('.rt__preview').text()).toContain('林默 —隸屬→')
    await wrapper.find('.rt__swap').trigger('click')
    expect(wrapper.find('.rt__preview').text()).toContain('—隸屬→ 林默')
  })
})
