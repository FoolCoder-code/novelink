import { createPinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import EntryPreviewCard from './EntryPreviewCard.vue'
import type { EntryPreview } from './asideModel'

const full: EntryPreview = {
  id: 'e1',
  typeId: 't-char',
  name: '林默',
  typeName: '角色',
  shape: 'circle',
  color: 'ember',
  summary: '外地來的信差，替灰港商會跑夜班貨運。',
  firstAppearance: ['第一卷', '第 1 章', '場景 1.1'],
  mentionCount: 42,
  aliases: ['默', '船夫'],
}

function mountCard(preview: EntryPreview = full, closable = false) {
  return mount(EntryPreviewCard, { props: { preview, closable }, global: { plugins: [createPinia()] } })
}

describe('EntryPreviewCard', () => {
  it('shows the name, the type tag and the summary', () => {
    const wrapper = mountCard()
    expect(wrapper.find('.nl-aside__name').text()).toBe('林默')
    expect(wrapper.find('.nl-aside__type').text()).toContain('角色')
    expect(wrapper.find('.nl-aside__summary').text()).toBe('外地來的信差，替灰港商會跑夜班貨運。')
  })

  it('shows the first appearance as the scene path and the mention total', () => {
    const wrapper = mountCard()
    const facts = wrapper.findAll('.nl-aside__fact')
    expect(facts[0].text()).toContain('首次出現')
    expect(facts[0].find('dd').text()).toBe('第一卷 / 第 1 章 / 場景 1.1')
    expect(facts[1].find('dd').text()).toBe('42')
  })

  it('falls back when the entry has no first appearance, no count and no summary', () => {
    const wrapper = mountCard({ ...full, summary: '', firstAppearance: null, mentionCount: null })
    expect(wrapper.find('.nl-aside__summary').exists()).toBe(false)
    const facts = wrapper.findAll('.nl-aside__fact')
    expect(facts[0].find('dd').text()).toContain('尚未出現')
    expect(facts[1].find('dd').text()).toBe('—')
  })

  it('shows the aliases joined only when there are some', () => {
    const withAliases = mountCard()
    const aliasFact = withAliases.findAll('.nl-aside__fact').find((f) => f.text().includes('別名'))
    expect(aliasFact?.find('dd').text()).toBe('默、船夫')

    const without = mountCard({ ...full, aliases: [] })
    expect(without.findAll('.nl-aside__fact').some((f) => f.text().includes('別名'))).toBe(false)
  })

  it('has no X where the panel has one', () => {
    expect(mountCard().find('.nl-aside__close').exists()).toBe(false)
  })

  it('emits close from the X button', async () => {
    const wrapper = mountCard(undefined, true)
    await wrapper.find('.nl-aside__close').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('emits open from the footer button and offers no new-note action', async () => {
    const wrapper = mountCard()
    expect(wrapper.text()).not.toContain('新增筆記')
    await wrapper.find('.nl-aside__footer button').trigger('click')
    expect(wrapper.emitted('open')).toHaveLength(1)
  })

  it('disables open when the entry has no type', () => {
    const wrapper = mountCard({ ...full, typeId: null })
    expect((wrapper.find('.nl-aside__footer button').element as HTMLButtonElement).disabled).toBe(true)
  })
})
