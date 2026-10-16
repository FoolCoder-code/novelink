import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getEntryNames } from '@/api/summary'
import {
  listRelationAliases,
  listRelationsForEntry,
  type Relation,
  type RelationAlias,
} from '@/api/timeline'
import { listEntryAliases, type EffectiveAlias } from '@/api/world'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import { useToastStore } from '@/stores/toast'
import AliasPreview from './AliasPreview.vue'

vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')

const aliases: EffectiveAlias[] = [
  { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
  { id: 'a2', text: '默默', isPrimary: false, key: 'mo', origin: 'own' },
  { id: 'a3', text: '碼頭的外地人', isPrimary: false, key: null, origin: 'project' },
]

const relations: Relation[] = [
  { id: 'r1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '師徒', createdAt: 1, bidirectional: false },
  { id: 'r2', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '同伴', createdAt: 1, bidirectional: true },
  { id: 'r3', sourceEntryId: 'e1', targetEntryId: 'e4', kind: '敵對', createdAt: 1, bidirectional: false },
]

const relationAliases: Record<string, RelationAlias[]> = {
  r1: [{ id: 'x1', relationId: 'r1', text: '師父', sort: 0, side: 'source' }],
  r2: [
    { id: 'x2', relationId: 'r2', text: '老夥伴', sort: 0, side: 'target' },
    { id: 'x3', relationId: 'r2', text: '同伴甲', sort: 1, side: 'source' },
  ],
  r3: [{ id: 'x4', relationId: 'r3', text: '死對頭', sort: 0, side: 'target' }],
}

function mountPreview(props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(AliasPreview, {
    props: { entryId: 'e1', handle: 'Test', entryName: '林默', ...props },
    global: { plugins: [pinia] },
  })
  return { wrapper, toast: useToastStore() }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listEntryAliases).mockResolvedValue(aliases)
  vi.mocked(listRelationsForEntry).mockResolvedValue([])
  vi.mocked(listRelationAliases).mockImplementation((id) => Promise.resolve(relationAliases[id] ?? []))
  vi.mocked(getEntryNames).mockResolvedValue([
    { id: 'e2', name: '阿青', handle: 'Qing', typeId: 't1', source: 'own' },
    { id: 'e3', name: '老周', handle: 'Zhou', typeId: 't1', source: 'own' },
  ])
})

describe('AliasPreview mentions', () => {
  it('shows the default row with the primary alias and the handle', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    const rows = wrapper.findAll('tbody tr')
    expect(rows[0].find('td').text()).toBe('@Test')
    expect(rows[0].text()).toContain('林默')
    expect(rows[0].text()).toContain('預設名稱 Default')
  })

  it('adds one row per keyed alias with the entry alias source', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[1].find('td').text()).toBe('@Test.mo')
    expect(rows[1].text()).toContain('默默')
    expect(rows[1].text()).toContain('條目別名 Entry alias')
  })

  it('labels the table headers and the syntax as provisional', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    expect(wrapper.findAll('th').map((th) => th.attributes('scope'))).toEqual(['col', 'col', 'col'])
    expect(wrapper.text()).toContain('在稿件裡引用 Mentioning in the manuscript')
    expect(wrapper.text()).toContain('（語法暫定）')
  })

  it('shows the empty state without aliases and no table', async () => {
    vi.mocked(listEntryAliases).mockResolvedValue([])
    const { wrapper } = mountPreview()
    await flushPromises()
    expect(wrapper.text()).toContain('尚無別名')
    expect(wrapper.find('table').exists()).toBe(false)
  })
})

describe('AliasPreview relation names', () => {
  it('names this entry by side: source aliases as source, target aliases only when bidirectional', async () => {
    vi.mocked(listRelationsForEntry).mockResolvedValue(relations)
    const { wrapper } = mountPreview()
    await flushPromises()
    expect(getEntryNames).toHaveBeenCalledWith(['e2', 'e3'])
    const text = wrapper.text()
    expect(text).toContain('師徒：阿青 眼中的 師父')
    expect(text).toContain('同伴：老周 眼中的 老夥伴')
    expect(text).not.toContain('同伴甲')
    expect(text).not.toContain('死對頭')
  })

  it('hides the relation list when there are no names', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    expect(wrapper.text()).not.toContain('關係下的稱呼')
  })
})

describe('AliasPreview unkeyed aliases', () => {
  it('lists aliases without a key and not primary, with the hint', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    const list = wrapper.findAll('ul.ap__list--muted li').map((li) => li.text())
    expect(list).toEqual(['碼頭的外地人'])
    expect(wrapper.text()).toContain('尚未設定別名鍵的別名')
    expect(wrapper.text()).toContain('設定別名鍵後才能在稿件中選用')
  })
})

describe('AliasPreview loading', () => {
  it('keeps the image library placeholder', async () => {
    const { wrapper } = mountPreview()
    await flushPromises()
    expect(wrapper.text()).toContain('圖片庫 Image library')
    expect(wrapper.text()).toContain('圖片匯入尚未支援')
    expect(wrapper.findComponent(ImagePlaceholder).props('disabled')).toBe(true)
  })

  it('reloads when the version changes', async () => {
    const { wrapper } = mountPreview({ version: 0 })
    await flushPromises()
    await wrapper.setProps({ version: 1 })
    await flushPromises()
    expect(listEntryAliases).toHaveBeenCalledTimes(2)
  })

  it('pushes a toast when loading fails', async () => {
    vi.mocked(listEntryAliases).mockRejectedValue({ code: 'sqlite', message: 'locked' })
    const { toast } = mountPreview()
    await flushPromises()
    expect(toast.current).toMatchObject({ text: 'locked', kind: 'error' })
  })
})
