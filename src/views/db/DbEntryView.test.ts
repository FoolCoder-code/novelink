import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent, h } from 'vue'
import { getEntryNames, getTypeCounts, listEntrySummaries } from '@/api/summary'
import { getEntry, listEntryAliases, listEntryValues, listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import DbEntryView from './DbEntryView.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')
vi.mock('@/api/save')
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0 },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1 },
  source: 'own',
}

function slot(id: string, name: string, kind: Slot['kind'], sort: number, extra: Partial<Slot> = {}): Slot {
  return { id, typeId: 't-char', name, kind, required: false, showInList: true, optionsJson: null, sort, ...extra }
}

const slots: Slot[] = [
  slot('name', '全名', 'TEXT', 0, { required: true }),
  slot('age', '年齡', 'NUMBER', 1),
  slot('note', '簡介', 'LONG_TEXT', 2),
  slot('faction', '所屬勢力', 'RELATION', 3, { optionsJson: '{"targetTypeId":"t-fac","multiple":false}' }),
]

const SlotStub = defineComponent({
  props: ['label', 'kind', 'state', 'required', 'relationTargetName', 'modelValue', 'error'],
  setup(props) {
    return () =>
      h(
        'div',
        {
          class: 'slot-stub',
          'data-label': props.label,
          'data-kind': props.kind,
          'data-state': props.state,
          'data-required': String(!!props.required),
          'data-target': props.relationTargetName ?? '',
          'data-error': props.error ?? '',
        },
        String(props.modelValue ?? ''),
      )
  },
})

const stub = { render: () => null }

function entryFixture(id: string, source: 'own' | 'group' | 'overridden' = 'own') {
  return { id, typeId: 't-char', source, createdAt: 0, updatedAt: 0 }
}

const ownValues = [
  { slotId: 'name', valueJson: '"林默"', source: 'own' as const },
  { slotId: 'age', valueJson: '27', source: 'own' as const },
  { slotId: 'note', valueJson: '"背景"', source: 'own' as const },
  { slotId: 'faction', valueJson: '"f1"', source: 'own' as const },
]

type MountOptions = { preloadSlots?: boolean; prepare?: () => void }

async function mountAt(path: string, { preloadSlots = true, prepare }: MountOptions = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null }
  const db = useDbStore()
  db.types = [characters, factions]
  if (preloadSlots) db.slots = { 't-char': slots }
  vi.mocked(listSlots).mockResolvedValue(slots)
  vi.mocked(listTypes).mockResolvedValue([characters, factions])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([])
  vi.mocked(getEntry).mockImplementation(async (id) => entryFixture(id))
  vi.mocked(listEntryValues).mockResolvedValue(ownValues)
  vi.mocked(listEntryAliases).mockResolvedValue([{ id: 'a1', text: '林默', isPrimary: true, origin: 'own' }])
  vi.mocked(getEntryNames).mockResolvedValue([{ id: 'f1', name: '灰港商會', typeId: 't-fac', source: 'own' }])
  prepare?.()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: DbEntryView },
      { path: '/db/:typeId/:entryId/relations', component: stub },
      { path: '/db/:typeId/:entryId/appearances', component: stub },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(
    { render: () => h(RouterView) },
    { global: { plugins: [pinia, router], stubs: { SlotField: SlotStub } } },
  )
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('DbEntryView loading and layout', () => {
  it('renders the header once the entry has loaded', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.find('h1').text()).toBe('林默')
  })

  it('renders fields in slot order with the design state and required flags', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const stubs = wrapper.findAll('.slot-stub')
    expect(stubs.map((s) => s.attributes('data-label'))).toEqual(['全名', '年齡', '簡介', '所屬勢力'])
    expect(stubs.map((s) => s.attributes('data-kind'))).toEqual(['TEXT', 'NUMBER', 'LONG_TEXT', 'RELATION'])
    expect(stubs.map((s) => s.attributes('data-state'))).toEqual(['own', 'own', 'own', 'own'])
    expect(stubs[0].attributes('data-required')).toBe('true')
    expect(stubs[1].attributes('data-required')).toBe('false')
  })

  it('spans both columns only for LONG_TEXT', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const cells = wrapper.findAll('.dbe-entry__cell')
    expect(cells.map((c) => c.classes().includes('dbe-entry__cell--wide'))).toEqual([false, false, true, false])
  })

  it('passes the target type name for RELATION fields and caches relation names', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const relation = wrapper.findAll('.slot-stub')[3]
    expect(relation.attributes('data-target')).toBe('勢力')
    expect(getEntryNames).toHaveBeenCalledWith(['f1'])
    expect(useDbStore().names.f1).toBe('灰港商會')
  })

  it('shows the not-found state with a link back to the type', async () => {
    const { wrapper } = await mountAt('/db/t-char/missing', {
      prepare: () => vi.mocked(getEntry).mockRejectedValue({ code: 'notFound', message: '找不到' }),
    })
    expect(wrapper.text()).toContain('找不到此條目')
    expect(wrapper.find('a').attributes('href')).toBe('/db/t-char')
    expect(wrapper.find('.slot-stub').exists()).toBe(false)
  })

  it('shows other load failures in an alert', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => vi.mocked(getEntry).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' }),
    })
    expect(wrapper.find('[role="alert"]').text()).toBe('讀取失敗')
  })

  it('loads the slots first when they are not cached', async () => {
    await mountAt('/db/t-char/e1', { preloadSlots: false })
    expect(listSlots).toHaveBeenCalledWith('t-char')
    expect(useDbStore().slots['t-char']).toHaveLength(4)
  })

  it('reloads when the entry changes', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    vi.mocked(listEntryAliases).mockResolvedValue([{ id: 'a2', text: '沈舟', isPrimary: true, origin: 'own' }])
    await router.push('/db/t-char/e2')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e2')
    expect(wrapper.find('h1').text()).toBe('沈舟')
  })

  it('shows the group note and inherited state for a group entry', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        vi.mocked(getEntry).mockResolvedValue(entryFixture('e1', 'group'))
        vi.mocked(listEntryValues).mockResolvedValue([{ slotId: 'name', valueJson: '"林默"', source: 'group' }])
      },
    })
    expect(wrapper.text()).toContain('這是群組條目。覆寫的欄位只影響這個專案。')
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-state')).toBe('inherited')
    expect(wrapper.findAll('.slot-stub')[1].attributes('data-state')).toBe('inherited')
  })
})
