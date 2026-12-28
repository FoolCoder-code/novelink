import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveMentionIds } from '@/api/mention'
import MentionChips from './MentionChips.vue'

vi.mock('@/api/mention', () => ({ resolveMentionIds: vi.fn() }))

const O = '\uE000'
const C = '\uE001'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(resolveMentionIds).mockReset()
})

describe('MentionChips', () => {
  it('shows one chip per distinct stored ref with the resolved name', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([
      { status: 'ok', displayText: '林默', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1', literal: null, slot: null },
      { status: 'ok', displayText: '甲', handle: 'ann', name: '沈舟', typeId: 't', entryId: 'e2', literal: null, slot: null },
    ])
    const text = `見 ${O}e:e1${C} 與 ${O}a:e2:v1${C} 又 ${O}e:e1${C}`
    const wrapper = mount(MentionChips, { props: { text } })
    await vi.waitFor(() => expect(resolveMentionIds).toHaveBeenCalled())
    await flushPromises()
    expect(resolveMentionIds).toHaveBeenCalledWith([{ entryId: 'e1' }, { entryId: 'e2', aliasValueId: 'v1' }])
    expect(wrapper.findAll('.mt-chip__name').map((n) => n.text())).toEqual(['林默', '甲'])
    expect(wrapper.findAll('.mt-chip__raw').map((n) => n.text())).toEqual(['@hero', '@ann'])
  })

  it('marks a missing reference as broken', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([
      { status: 'entryMissing', displayText: '', handle: '', name: '', typeId: '', entryId: 'e9', literal: null, slot: null },
    ])
    const wrapper = mount(MentionChips, { props: { text: `${O}e:e9${C}` } })
    await vi.waitFor(() => expect(wrapper.find('.mt-chip.is-broken').exists()).toBe(true))
    expect(wrapper.find('.mt-chip__name').text()).toBe('無法解析 Unresolved')
  })

  it('shows an empty field by its name, muted', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([
      { status: 'ok', displayText: null, handle: 'hero', name: '林默', typeId: 't', entryId: 'e1', literal: '{{hero.年齡}}', slot: { name: '年齡', kind: 'NUMBER', optionsJson: null, valueJson: null } },
    ])
    const wrapper = mount(MentionChips, { props: { text: `${O}s:e1:age${C}` } })
    await vi.waitFor(() => expect(wrapper.find('.mt-chip.is-empty').exists()).toBe(true))
    expect(wrapper.find('.mt-chip__name').text()).toBe('年齡')
  })

  it('renders nothing for plain or legacy text and makes no call', async () => {
    const wrapper = mount(MentionChips, { props: { text: '沒有提及 @hero' } })
    await flushPromises()
    expect(wrapper.find('.mt-chips').exists()).toBe(false)
    expect(resolveMentionIds).not.toHaveBeenCalled()
  })

  it('takes its colours from the mention style variables, not a fixed tint', () => {
    const source = readFileSync(resolve(__dirname, 'MentionChips.vue'), 'utf8')
    expect(source).toContain("import './mentionStyle.css'")
    expect(source).toContain('var(--mention-bg')
    expect(source).not.toContain('var(--accent-tint)')
  })
})
