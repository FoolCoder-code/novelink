import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listAliasOptions, type AliasOption } from '@/api/timeline'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import AliasPreview from './AliasPreview.vue'

vi.mock('@/api/timeline')

const options: AliasOption[] = [
  { id: 'a1', text: '林默', kind: 'entry' },
  { id: 'ra1', text: '商會信差', kind: 'relation' },
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listAliasOptions).mockResolvedValue(options)
})

describe('AliasPreview', () => {
  it('lists the citation options with a label per kind', async () => {
    const wrapper = mount(AliasPreview, { props: { entryId: 'e1' } })
    await flushPromises()
    expect(listAliasOptions).toHaveBeenCalledWith('e1')
    expect(wrapper.text()).toContain('可用於引用的別名 Aliases available for @-mentions')
    const items = wrapper.findAll('li')
    expect(items[0].text()).toContain('@林默')
    expect(items[0].text()).toContain('條目別名')
    expect(items[1].text()).toContain('@商會信差')
    expect(items[1].text()).toContain('關係別名')
  })

  it('shows the empty state without options', async () => {
    vi.mocked(listAliasOptions).mockResolvedValue([])
    const wrapper = mount(AliasPreview, { props: { entryId: 'e1' } })
    await flushPromises()
    expect(wrapper.text()).toContain('尚無別名')
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it('renders a disabled image placeholder and the unsupported note', async () => {
    const wrapper = mount(AliasPreview, { props: { entryId: 'e1' } })
    await flushPromises()
    expect(wrapper.text()).toContain('圖片庫 Image library')
    expect(wrapper.text()).toContain('圖片匯入尚未支援')
    const placeholder = wrapper.findComponent(ImagePlaceholder)
    expect(placeholder.props('disabled')).toBe(true)
    expect(wrapper.find('button[aria-disabled="true"]').exists()).toBe(true)
  })

  it('reloads when the version changes', async () => {
    const wrapper = mount(AliasPreview, { props: { entryId: 'e1', version: 0 } })
    await flushPromises()
    await wrapper.setProps({ version: 1 })
    await flushPromises()
    expect(listAliasOptions).toHaveBeenCalledTimes(2)
  })

  it('reloads for another entry', async () => {
    const wrapper = mount(AliasPreview, { props: { entryId: 'e1' } })
    await flushPromises()
    await wrapper.setProps({ entryId: 'e2' })
    await flushPromises()
    expect(vi.mocked(listAliasOptions).mock.calls.map((c) => c[0])).toEqual(['e1', 'e2'])
  })
})
