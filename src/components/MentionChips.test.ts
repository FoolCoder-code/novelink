import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveMentions } from '@/api/mention'
import MentionChips from './MentionChips.vue'

vi.mock('@/api/mention', () => ({ resolveMentions: vi.fn() }))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(resolveMentions).mockReset()
})

describe('MentionChips', () => {
  it('shows one chip per distinct mention with the resolved name', async () => {
    vi.mocked(resolveMentions).mockResolvedValue([
      { status: 'resolved', entryId: 'e1', display: 'Hero', kind: { type: 'name' } },
      { status: 'resolved', entryId: 'e2', display: '徒弟甲', kind: { type: 'aliasValue', key: '徒弟', idx: 1 } },
    ])
    const wrapper = mount(MentionChips, { props: { text: '@hero 與 @ann:徒弟:bob 又 @hero' } })
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.findAll('.mt-chip')).toHaveLength(2))
    await vi.waitFor(() => expect(resolveMentions).toHaveBeenCalledWith(['@hero', '@ann:徒弟:bob']))
    expect(wrapper.findAll('.mt-chip__name').map((n) => n.text())).toEqual(['Hero', '徒弟甲'])
  })

  it('marks an unknown mention as broken', async () => {
    vi.mocked(resolveMentions).mockResolvedValue([{ status: 'unresolved', reason: { code: 'unknownHandle' } }])
    const wrapper = mount(MentionChips, { props: { text: '@nobody' } })
    await vi.waitFor(() => expect(wrapper.find('.mt-chip.is-broken').exists()).toBe(true))
    expect(wrapper.find('.mt-chip__raw').text()).toBe('@nobody')
  })

  it('renders nothing without mentions and makes no call', () => {
    const wrapper = mount(MentionChips, { props: { text: '沒有提及' } })
    expect(wrapper.find('.mt-chips').exists()).toBe(false)
    expect(resolveMentions).not.toHaveBeenCalled()
  })
})
