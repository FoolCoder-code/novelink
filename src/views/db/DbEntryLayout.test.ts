import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent, h, type Component } from 'vue'
import { listEntrySummaries, getTypeCounts, getEntryNames } from '@/api/summary'
import { getManuscriptTree, getScenesMentioning } from '@/api/manuscript'
import { getEntry, listEntryAliases, listEntryValues, listSlots, listTypes, type EffectiveAlias, type EffectiveType, type Slot } from '@/api/world'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { useDbStore } from '@/stores/db'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useDirtyStore } from '@/stores/dirty'
import { useEntryTabStore } from '@/stores/entryTab'
import { useSessionStore } from '@/stores/session'
import DbEntryLayout from './DbEntryLayout.vue'
import DbEntryView from './DbEntryView.vue'
import DbRelationsView from './DbRelationsView.vue'
import DbAppearancesView from './DbAppearancesView.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')
vi.mock('@/api/save')
vi.mock('@/api/timeline')
vi.mock('@/api/manuscript')
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0 },
  source: 'own',
}

const slots: Slot[] = [
  { id: 'name', typeId: 't-char', name: '全名', kind: 'TEXT', required: false, showInList: true, optionsJson: null, sort: 0 },
]

const SlotStub = defineComponent({
  props: ['label', 'kind', 'state', 'required', 'relationTargetName', 'modelValue', 'error'],
  setup(props) {
    return () => h('div', { class: 'slot-stub' }, String(props.modelValue ?? ''))
  },
})

const aliases: EffectiveAlias[] = [{ id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' }]
const stub: Component = { render: () => h('div', { class: 'stub' }) }

async function mountAt(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = [characters]
  db.slots = { 't-char': slots }
  vi.mocked(listSlots).mockResolvedValue(slots)
  vi.mocked(listTypes).mockResolvedValue([characters])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([])
  vi.mocked(getEntryNames).mockResolvedValue([])
  vi.mocked(getEntry).mockImplementation(async (id) => ({ id, typeId: 't-char', handle: id, name: id, source: 'own', handleSync: false, createdAt: 0, updatedAt: 0 }))
  vi.mocked(listEntryValues).mockResolvedValue([{ slotId: 'name', valueJson: '"林默"', source: 'own' }])
  vi.mocked(listEntryAliases).mockResolvedValue(aliases)
  const children = [
    { path: '', component: DbEntryView, meta: { entryTab: 'profile' } },
    { path: 'relations', component: DbRelationsView, meta: { entryTab: 'relations' } },
    { path: 'appearances', component: DbAppearancesView, meta: { entryTab: 'appearances' } },
  ]
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: DbEntryLayout, children },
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

function header(wrapper: ReturnType<typeof mount>) {
  return wrapper.findComponent(EntryHeader)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getScenesMentioning).mockResolvedValue([])
  vi.mocked(getManuscriptTree).mockResolvedValue([])
})

describe('DbEntryLayout remembered tab', () => {
  it('remembers the open tab in the entry tab store', async () => {
    const { router } = await mountAt('/db/t-char/e1')
    expect(useEntryTabStore().tab).toBe('profile')
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(useEntryTabStore().tab).toBe('relations')
  })

  it('keeps the same tab when navigating to another entry', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1/relations')
    await router.push(useEntryNavigation().entryPath('t-char', 'e2'))
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e2/relations')
    expect(header(wrapper).props('tab')).toBe('relations')
  })
})

describe('DbEntryLayout header', () => {
  it('renders the header once and keeps the same instance across tab switches', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    const firstUid = header(wrapper).vm.$.uid
    expect(wrapper.findAllComponents(EntryHeader)).toHaveLength(1)

    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(wrapper.findAllComponents(EntryHeader)).toHaveLength(1)
    expect(header(wrapper).vm.$.uid).toBe(firstUid)

    await router.push('/db/t-char/e1/appearances')
    await flushPromises()
    expect(header(wrapper).vm.$.uid).toBe(firstUid)
    expect(header(wrapper).props('tab')).toBe('appearances')
  })

  it('loads the entry once when switching tabs', async () => {
    const { router } = await mountAt('/db/t-char/e1')
    vi.mocked(getEntry).mockClear()
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(getEntry).not.toHaveBeenCalled()
  })

  it('shows Save only on the profile tab', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    expect(header(wrapper).props('showSave')).toBe(true)
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(1)

    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(header(wrapper).props('showSave')).toBe(false)
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(0)

    await router.push('/db/t-char/e1/appearances')
    await flushPromises()
    expect(header(wrapper).props('showSave')).toBe(false)
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(0)
  })

  it('wraps every tab body in the one shared body element', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    const body = wrapper.find('.del__body')
    expect(body.exists()).toBe(true)
    expect(body.findComponent(DbEntryView).exists()).toBe(true)

    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(wrapper.findAll('.del__body')).toHaveLength(1)
    expect(wrapper.find('.del__body').findComponent(DbRelationsView).exists()).toBe(true)

    await router.push('/db/t-char/e1/appearances')
    await flushPromises()
    expect(wrapper.findAll('.del__body')).toHaveLength(1)
    expect(wrapper.find('.del__body').findComponent(DbAppearancesView).exists()).toBe(true)
  })
})

describe('DbEntryLayout unsaved guard', () => {
  it('asks when leaving a dirty profile for another tab and stays when cancelled', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()
    expect(useDirtyStore().dirtyIds).toEqual(['entry:e1'])

    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1')
  })

  it('leaves for another tab when the user discards', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()

    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1/relations')
    expect(header(wrapper).props('showSave')).toBe(false)
  })

  it('switches tabs without a prompt when the profile is clean', async () => {
    const { router } = await mountAt('/db/t-char/e1')
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard')
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(useDirtyStore().confirmOpen).toBe(false)
    expect(useDirtyStore().dirtyIds).toEqual([])
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1/relations')
  })
})
