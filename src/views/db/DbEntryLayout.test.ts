import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent, h, type Component } from 'vue'
import { listEntrySummaries, getTypeCounts, getEntryNames, type EntrySummary } from '@/api/summary'
import { getManuscriptTree, getScenesMentioning } from '@/api/manuscript'
import { getEntry, listEntryAliases, listEntryValues, listSlots, listTypes, type EffectiveAlias, type EffectiveType, type Slot } from '@/api/world'
import { saveEntry } from '@/api/save'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { useDbStore } from '@/stores/db'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useDirtyStore } from '@/stores/dirty'
import { useEntryTabStore } from '@/stores/entryTab'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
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
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const slots: Slot[] = [
  { id: 'name', typeId: 't-char', name: '全名', kind: 'TEXT', required: false, showInList: true, optionsJson: null, sort: 0, systemKey: null, system: false },
]

const SlotStub = defineComponent({
  props: ['label', 'kind', 'state', 'required', 'relationTargetName', 'modelValue', 'error'],
  setup(props) {
    return () =>
      h('div', { class: 'slot-stub' }, [String(props.modelValue ?? ''), h('div', { class: 'nl-slot__field' }, [h('input')])])
  },
})

const aliases: EffectiveAlias[] = [{ id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' }]
const stub: Component = { render: () => h('div', { class: 'stub' }) }

interface MountOptions {
  slotList?: Slot[]
  entryTypeId?: string
}

async function mountAt(path: string, { slotList = slots, entryTypeId = 't-char' }: MountOptions = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = [characters]
  db.slots = { 't-char': slotList }
  vi.mocked(listSlots).mockResolvedValue(slotList)
  vi.mocked(listTypes).mockResolvedValue([characters])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([])
  vi.mocked(getEntryNames).mockResolvedValue([])
  vi.mocked(getEntry).mockImplementation(async (id) => ({ id, typeId: entryTypeId, handle: id, name: id, source: 'own', handleSync: false, createdAt: 0, updatedAt: 0 }))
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
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: DbEntryLayout, children },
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

describe('DbEntryLayout with a type that no longer exists', () => {
  it('shows the entry without its type instead of failing', async () => {
    const { wrapper } = await mountAt('/db/t-gone/e1', { entryTypeId: 't-gone', slotList: [] })
    expect(header(wrapper).exists()).toBe(true)
    expect(wrapper.text()).toContain('e1')
  })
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

  it('shows Copy, Delete and Save on every tab', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    for (const path of ['/db/t-char/e1', '/db/t-char/e1/relations', '/db/t-char/e1/appearances']) {
      await router.push(path)
      await flushPromises()
      expect(header(wrapper).findAll('button').map((b) => b.text())).toEqual(['複製引用 Copy @', '刪除 Delete', '儲存 Save'])
    }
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
  it('keeps the draft across tab switches without a prompt', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard')
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1/relations')
    expect(useDirtyStore().dirtyIds).toEqual(['entry:e1'])
  })

  it('asks before leaving for another entry and stays when cancelled', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
    await router.push('/db/t-char/e2')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(router.currentRoute.value.params.entryId).toBe('e1')
  })

  it('switches tabs without a prompt when the profile is clean', async () => {
    const { router } = await mountAt('/db/t-char/e1')
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard')
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(useDirtyStore().confirmOpen).toBe(false)
    expect(useDirtyStore().dirtyIds).toEqual([])
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1/relations')
  })
})

describe('DbEntryLayout save from any tab', () => {
  const requiredSlots: Slot[] = [{ ...slots[0], required: true }]

  it('saves the profile draft from the relations tab', async () => {
    vi.mocked(saveEntry).mockResolvedValue({
      entry: { id: 'e1', typeId: 't-char', handle: 'e1', name: '改過', source: 'own', handleSync: false, createdAt: 0, updatedAt: 0 },
      values: [{ slotId: 'name', valueJson: '"改過"', source: 'own' }],
      aliases: [],
    })
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    expect(header(wrapper).props('canSave')).toBe(true)
    await wrapper.find('[data-ui="button:primary"]').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', { values: [{ slotId: 'name', valueJson: '"改過"' }], aliases: null })
    expect(useDirtyStore().dirtyIds).toEqual([])
  })

  it('keeps Save disabled on a tab when nothing is dirty', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    await router.push('/db/t-char/e1/appearances')
    await flushPromises()
    expect(wrapper.find('[data-ui="button:primary"]').attributes('disabled')).toBeDefined()
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('keeps the edit when switching tabs and back to Profile', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '改過')
    await flushPromises()
    await router.push('/db/t-char/e1/appearances')
    await flushPromises()
    await router.push('/db/t-char/e1')
    await flushPromises()
    expect(wrapper.findComponent(SlotStub).props('modelValue')).toBe('改過')
    expect(header(wrapper).props('canSave')).toBe(true)
  })

  it('sends an invalid save from the relations tab back to Profile and focuses the field', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1', { slotList: requiredSlots })
    wrapper.findComponent(SlotStub).vm.$emit('update:modelValue', '')
    await flushPromises()
    await router.push('/db/t-char/e1/relations')
    await flushPromises()
    const push = vi.spyOn(useToastStore(), 'push')
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    await wrapper.find('[data-ui="button:primary"]').trigger('click')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1')
    expect(focus.mock.contexts[0]).toBe(wrapper.find('[data-slot="name"] input').element)
    focus.mockRestore()
  })
})

function ownedEntry(id: string, source: 'own' | 'group' | 'overridden') {
  return { id, typeId: 't-char', handle: id, name: id, source, handleSync: false, createdAt: 0, updatedAt: 0 }
}

describe('DbEntryLayout reloads after a version switch or move', () => {
  it('reloads the entry and its source when the same entry opens in the group window', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    expect(header(wrapper).props('source')).toBe('own')

    vi.mocked(getEntry).mockResolvedValue(ownedEntry('e1', 'group'))
    await router.push('/group/db/t-char/e1')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e1')
    expect(header(wrapper).props('source')).toBe('group')
    expect(wrapper.findComponent(SlotStub).props('state')).toBe('inherited')

    vi.mocked(getEntry).mockResolvedValue(ownedEntry('e1', 'own'))
    await router.push('/db/t-char/e1')
    await flushPromises()
    expect(header(wrapper).props('source')).toBe('own')
    expect(wrapper.findComponent(SlotStub).props('state')).toBe('own')
  })

  it('reloads when the entry source changes in place after a move or override', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const db = useDbStore()
    db.summaries = [{ id: 'e1', typeId: 't-char', handle: 'e1', name: 'e1', source: 'own' }] as EntrySummary[]
    await flushPromises()
    vi.mocked(getEntry).mockClear()

    vi.mocked(getEntry).mockResolvedValue(ownedEntry('e1', 'group'))
    db.summaries = [{ id: 'e1', typeId: 't-char', handle: 'e1', name: 'e1', source: 'group' }] as EntrySummary[]
    await flushPromises()
    expect(getEntry).toHaveBeenCalledTimes(1)
    expect(header(wrapper).props('source')).toBe('group')
  })

  it('does not reload when the summary source matches the source the page already loaded', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const db = useDbStore()
    db.summaries = [{ id: 'e1', typeId: 't-char', handle: 'e1', name: 'e1', source: 'own' }] as EntrySummary[]
    await flushPromises()
    vi.mocked(getEntry).mockClear()

    db.summaries = [{ id: 'e1', typeId: 't-char', handle: 'e1', name: 'e1', source: 'own' }] as EntrySummary[]
    await flushPromises()
    expect(getEntry).not.toHaveBeenCalled()
    expect(wrapper.findComponent(SlotStub).props('modelValue')).toBe('林默')
  })
})
