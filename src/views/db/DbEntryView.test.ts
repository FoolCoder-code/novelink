import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent, h } from 'vue'
import { convertLiteralMentions } from '@/api/mention'
import { saveEntry } from '@/api/save'
import { getEntryNames, getTypeCounts, listEntrySummaries } from '@/api/summary'
import {
  getEntry,
  updateSlot,
  listEntryAliases,
  listEntryValues,
  listSlots,
  listTypes,
  setEntryHandle,
  setEntryHandleSync,
  setEntryName,
  setEntryNameOverride,
  type EffectiveType,
  type Slot,
} from '@/api/world'
import { requiredMessage } from '@/components/db/entry/useEntryDraft'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore, type InterfaceLevel } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import DbEntryView from './DbEntryView.vue'
import DbEntryLayout from './DbEntryLayout.vue'

const entryChildren = [
  { path: '', component: DbEntryView, meta: { entryTab: 'profile' } },
  { path: 'relations', component: { render: () => null }, meta: { entryTab: 'relations' } },
  { path: 'appearances', component: { render: () => null }, meta: { entryTab: 'appearances' } },
]

vi.mock('@/api/world')
vi.mock('@/api/mention')
vi.mock('@/api/summary')
vi.mock('@/api/save')
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'own',
}

function slot(id: string, name: string, kind: Slot['kind'], sort: number, extra: Partial<Slot> = {}): Slot {
  return { id, typeId: 't-char', name, kind, required: false, showInList: true, optionsJson: null, sort, systemKey: null, system: false, ...extra }
}

const slots: Slot[] = [
  slot('name', '全名', 'TEXT', 0, { required: true }),
  slot('age', '年齡', 'NUMBER', 1),
  slot('note', '簡介', 'LONG_TEXT', 2),
  slot('faction', '所屬勢力', 'RELATION', 3, { optionsJson: '{"targetTypeId":"t-fac","multiple":false}' }),
]

const SlotStub = defineComponent({
  props: ['label', 'kind', 'state', 'required', 'relationTargetName', 'modelValue', 'error', 'options', 'slotOverridden', 'lookup'],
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
          'data-options': JSON.stringify(props.options ?? {}),
          'data-slot-overridden': String(!!props.slotOverridden),
          'data-owner': (props.lookup as { ownerId?: string } | undefined)?.ownerId ?? '',
        },
        [String(props.modelValue ?? ''), h('div', { class: 'nl-slot__field' }, [h('input')])],
      )
  },
})

const stub = { render: () => null }

function entryFixture(id: string, source: 'own' | 'group' | 'overridden' = 'own') {
  return { id, typeId: 't-char', handle: id, name: id === 'e2' ? '沈舟' : '林默', handleSync: false, source, createdAt: 0, updatedAt: 0 }
}

const ownValues = [
  { slotId: 'name', valueJson: '"林默"', source: 'own' as const },
  { slotId: 'age', valueJson: '27', source: 'own' as const },
  { slotId: 'note', valueJson: '"背景"', source: 'own' as const },
  { slotId: 'faction', valueJson: '"f1"', source: 'own' as const },
]

type MountOptions = {
  preloadSlots?: boolean
  prepare?: () => void
  kind?: 'project' | 'group'
  slotList?: Slot[]
  /** Mounts the real SlotField instead of the stub. */
  realFields?: boolean
  /** Attaches to the document, for focus. */
  attach?: boolean
}

async function mountAt(
  path: string,
  { preloadSlots = true, prepare, kind = 'project', slotList = slots, realFields = false, attach = false }: MountOptions = {},
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = [characters, factions]
  if (preloadSlots) db.slots = { 't-char': slotList }
  vi.mocked(listSlots).mockResolvedValue(slotList)
  vi.mocked(listTypes).mockResolvedValue([characters, factions])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([])
  vi.mocked(getEntry).mockImplementation(async (id) => entryFixture(id))
  vi.mocked(listEntryValues).mockResolvedValue(ownValues)
  vi.mocked(listEntryAliases).mockResolvedValue([{ id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' }])
  vi.mocked(getEntryNames).mockResolvedValue([{ id: 'f1', handle: 'f1', name: '灰港商會', typeId: 't-fac', source: 'own' }])
  prepare?.()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: DbEntryLayout, children: entryChildren },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: DbEntryLayout, children: entryChildren },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(
    { render: () => h(RouterView) },
    { global: { plugins: [pinia, router], stubs: realFields ? {} : { SlotField: SlotStub } }, attachTo: attach ? document.body : undefined },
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

  it('spans each cell by its stored width, or by kind when automatic', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const spans = wrapper.findAll('.dbe-entry__cell').map((c) => (c.element as HTMLElement).style.getPropertyValue('--w'))
    expect(spans).toEqual(['4', '2', '8', '4'])
  })

  it('writes the slot with the new width when the grip is moved with the arrow keys', async () => {
    vi.mocked(updateSlot).mockImplementation(async (id, name, required, showInList, optionsJson) => ({ ...slot(id, name, 'TEXT', 0), required, showInList, optionsJson }))
    const { wrapper } = await mountAt('/db/t-char/e1')
    await wrapper.find('[data-slot="name"] .dbe-entry__grip').trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(updateSlot).toHaveBeenCalledWith('name', '全名', true, true, '{"width":5}')
    expect((wrapper.find('[data-slot="name"]').element as HTMLElement).style.getPropertyValue('--w')).toBe('5')
  })

  it('offers reset-to-auto (dimmed while automatic) and fit from the cell menu, and keeps the browser menu on inputs', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', { slotList: [slot('name', '全名', 'TEXT', 0)] })
    await wrapper.find('[data-slot="name"] input').trigger('contextmenu')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    await wrapper.find('[data-slot="name"]').trigger('contextmenu')
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(items.map((i) => i.textContent?.trim())).toEqual(['調回自動寬度 Reset to auto width已是自動寬度 Already automatic', '調至最適寬度 Fit width'])
    expect(items[0].getAttribute('aria-disabled')).toBe('true')
    wrapper.unmount()
  })

  it('opens the width menu from the grip with Shift+F10 and hands focus back to the grip on Escape', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', { slotList: [slot('name', '全名', 'TEXT', 0)], attach: true })
    const grip = wrapper.find('[data-slot="name"] .dbe-entry__grip').element as HTMLElement
    grip.focus()
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    await flushPromises()
    // Reset is dimmed while automatic, so focus starts on fit.
    expect(document.activeElement?.textContent).toContain('調至最適寬度')
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flushPromises()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(grip)
    wrapper.unmount()
  })



  it('passes the target type name for RELATION fields and caches relation names', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const relation = wrapper.findAll('.slot-stub')[3]
    expect(relation.attributes('data-target')).toBe('勢力')
    expect(getEntryNames).toHaveBeenCalledWith(['f1'])
    expect(useDbStore().names.f1).toBe('灰港商會')
  })

  it('passes the route entry id as the lookup owner to relation fields', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.findAll('.slot-stub')[3].attributes('data-owner')).toBe('e1')
  })

  it('shows the not-found state with a link back to the type', async () => {
    const { wrapper } = await mountAt('/db/t-char/missing', {
      prepare: () => vi.mocked(getEntry).mockRejectedValue({ code: 'notFound', message: '找不到' }),
    })
    expect(wrapper.text()).toContain('找不到此條目')
    expect(wrapper.find('a').attributes('href')).toBe('/db/t-char')
    expect(wrapper.find('.slot-stub').exists()).toBe(false)
  })

  it('pushes other load failures as a toast and shows no inline alert', async () => {
    let spy: ReturnType<typeof vi.spyOn> | undefined
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        spy = vi.spyOn(useToastStore(), 'pushError')
        vi.mocked(getEntry).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
      },
    })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(useToastStore().current).toMatchObject({ text: '讀取失敗', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('h1').exists()).toBe(false)
  })

  it('pushes a toast and shows no fields when the slots fail to load', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      preloadSlots: false,
      prepare: () => vi.mocked(listSlots).mockRejectedValue({ code: 'sqlite', message: '欄位讀取失敗' }),
    })
    expect(useToastStore().current?.text).toBe('欄位讀取失敗')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('.slot-stub').exists()).toBe(false)
  })

  it('passes the entry handle and handle conflict to the header', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        useDbStore().summaries = [
          { id: 'e1', typeId: 't-char', handle: 'lin', handleConflict: true, source: 'own', name: '林默', listValues: [], mentionCount: 0, createdAt: 0, updatedAt: 0 },
        ]
      },
    })
    expect(useDbStore().summaries).toHaveLength(1)
    const header = wrapper.findComponent(EntryHeader)
    expect(header.props('handle')).toBe('e1')
    expect(header.props('handleConflict')).toBe(true)
  })

  it('passes handleConflict false when the entry is not in the summaries', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.findComponent(EntryHeader).props('handleConflict')).toBe(false)
  })

  it('shows the grid and no empty state when the type has fields', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.find('.dbe-entry__grid').exists()).toBe(true)
    expect(wrapper.find('.dbe-entry__empty').exists()).toBe(false)
  })

  it('shows a guided empty state with a link to the slot designer for a type without fields', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        useDbStore().slots = { 't-char': [] }
      },
    })
    expect(wrapper.find('.dbe-entry__grid').exists()).toBe(false)
    expect(wrapper.find('h2').text()).toBe('這個類型還沒有欄位 This type has no fields yet')
    expect(wrapper.text()).toContain('欄位定義條目的資料')
    const link = wrapper.findAll('a').find((a) => a.text().includes('前往欄位設計'))
    expect(link?.attributes('href')).toBe('/db/t-char/slots')
    expect(wrapper.find('h1').text()).toBe('林默')
  })

  it('offers the slot designer for a group type seen from a project, since project fields can be added there', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        useDbStore().types = [{ ...characters, source: 'group' }, factions]
        useDbStore().slots = { 't-char': [] }
      },
    })
    expect(wrapper.text()).toContain('欄位定義條目的資料')
    const link = wrapper.findAll('a').find((a) => a.text().includes('前往欄位設計'))
    expect(link?.attributes('href')).toBe('/db/t-char/slots')
  })

  it('keeps the slot link for a group type seen from a group session', async () => {
    const { wrapper } = await mountAt('/group/db/t-char/e1', {
      kind: 'group',
      prepare: () => {
        useDbStore().types = [{ ...characters, source: 'group' }, factions]
        useDbStore().slots = { 't-char': [] }
      },
    })
    const link = wrapper.findAll('a').find((a) => a.text().includes('前往欄位設計'))
    expect(link?.attributes('href')).toBe('/group/db/t-char/slots')
  })

  it('caches RELATION ids nested in TABLE columns', async () => {
    const table = slot('inv', '隨身物品', 'TABLE', 4, {
      optionsJson: '{"columns":[{"id":"item","name":"物品","kind":"RELATION","options":{"targetTypeId":null,"multiple":false}}],"defaultView":"table"}',
    })
    await mountAt('/db/t-char/e1', {
      prepare: () => {
        useDbStore().slots = { 't-char': [...slots, table] }
        vi.mocked(listEntryValues).mockResolvedValue([...ownValues, { slotId: 'inv', valueJson: '[{"item":"f2"}]', source: 'own' }])
      },
    })
    expect(getEntryNames).toHaveBeenCalledWith(['f1', 'f2'])
  })

  it('loads the slots first when they are not cached', async () => {
    await mountAt('/db/t-char/e1', { preloadSlots: false })
    expect(listSlots).toHaveBeenCalledWith('t-char')
    expect(useDbStore().slots['t-char']).toHaveLength(4)
  })

  it('reloads when the entry changes', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    vi.mocked(listEntryAliases).mockResolvedValue([{ id: 'a2', text: '沈舟', isPrimary: true, key: null, origin: 'own' }])
    await router.push('/db/t-char/e2')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e2')
    expect(wrapper.find('h1').text()).toBe('沈舟')
  })

  it('renders an overridden group slot with its overridden name, required flag and options, and marks it', async () => {
    const overridden = slot('age', '年齡', 'NUMBER', 0, {
      origin: 'overridden',
      required: true,
      optionsJson: '{"integer":true,"min":null,"max":null,"unit":"歲"}',
    })
    const { wrapper } = await mountAt('/db/t-char/e1', {
      slotList: [overridden, slots[0]],
      prepare: () => {
        vi.mocked(getEntry).mockResolvedValue(entryFixture('e1', 'group'))
        vi.mocked(listEntryValues).mockResolvedValue([{ slotId: 'age', valueJson: '30', source: 'group' }])
      },
    })
    const first = wrapper.findAll('.slot-stub')[0]
    expect(first.attributes('data-label')).toBe('年齡')
    expect(first.attributes('data-required')).toBe('true')
    expect(first.attributes('data-slot-overridden')).toBe('true')
    expect(JSON.parse(first.attributes('data-options') ?? '{}')).toMatchObject({ integer: true, unit: '歲' })
    expect(wrapper.findAll('.slot-stub')[1].attributes('data-slot-overridden')).toBe('false')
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

describe('DbEntryView save, guard and group flows', () => {
  it('saves the changed slot, rebases the draft and refreshes the list', async () => {
    vi.mocked(saveEntry).mockResolvedValue({
      entry: entryFixture('e1'),
      values: ownValues.map((v) => (v.slotId === 'age' ? { ...v, valueJson: '30' } : v)),
      aliases: [],
    })
    const { wrapper } = await mountAt('/db/t-char/e1')
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    expect(useDirtyStore().isDirty).toBe(true)
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', { values: [{ slotId: 'age', valueJson: '30' }], aliases: null })
    expect(useDirtyStore().isDirty).toBe(false)
    expect(wrapper.find('.nl-btn--primary').attributes('disabled')).toBeDefined()
    expect(listTypes).toHaveBeenCalledTimes(1)
  })

  it('keeps Save disabled and makes no call when nothing changed', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.find('.nl-btn--primary').attributes('disabled')).toBeDefined()
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('blocks save on a required empty field and shows the error on it', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    wrapper.findAllComponents(SlotStub)[0].vm.$emit('update:modelValue', '')
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe(requiredMessage())
    expect(useToastStore().current?.text).toBe('此欄位為必填：全名 Required: 全名')
    expect(useDirtyStore().isDirty).toBe(true)
  })

  it('pushes the API error as a toast and keeps the draft dirty', async () => {
    vi.mocked(saveEntry).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const { wrapper } = await mountAt('/db/t-char/e1')
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('寫入失敗')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(useDirtyStore().isDirty).toBe(true)
  })

  it('registers the unsaved guard and unregisters it on unmount', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const dirty = useDirtyStore()
    expect(dirty.sources.has('entry:e1')).toBe(true)
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    expect(dirty.dirtyIds).toEqual(['entry:e1'])
    wrapper.unmount()
    expect(dirty.sources.has('entry:e1')).toBe(false)
  })

  it('asks before switching entries and stays when cancelled', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1')
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
    await router.push('/db/t-char/e2')
    await flushPromises()
    expect(router.currentRoute.value.params.entryId).toBe('e1')
  })

  it('overrides an inherited group slot and saves the overridden value', async () => {
    vi.mocked(saveEntry).mockResolvedValue({
      entry: entryFixture('e1', 'overridden'),
      values: [{ slotId: 'name', valueJson: '"專案名"', source: 'override' }],
      aliases: [],
    })
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        vi.mocked(getEntry).mockResolvedValue(entryFixture('e1', 'group'))
        vi.mocked(listEntryValues).mockResolvedValue([{ slotId: 'name', valueJson: '"群組名"', source: 'group' }])
      },
    })
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-state')).toBe('inherited')
    wrapper.findAllComponents(SlotStub)[0].vm.$emit('override')
    await flushPromises()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-state')).toBe('overridden')
    wrapper.findAllComponents(SlotStub)[0].vm.$emit('update:modelValue', '專案名')
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [{ slotId: 'name', valueJson: '"專案名"' }],
      aliases: null,
    })
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-state')).toBe('overridden')
  })

  it('reverts a baseline override, shows the hint, and sends null on save', async () => {
    vi.mocked(saveEntry).mockResolvedValue({
      entry: entryFixture('e1', 'group'),
      values: [{ slotId: 'age', valueJson: '40', source: 'group' }],
      aliases: [],
    })
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => {
        vi.mocked(getEntry).mockResolvedValue(entryFixture('e1', 'group'))
        vi.mocked(listEntryValues).mockResolvedValue([{ slotId: 'age', valueJson: '40', source: 'override' }])
      },
    })
    expect(wrapper.findAll('.slot-stub')[1].attributes('data-state')).toBe('overridden')
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('revert')
    await flushPromises()
    expect(wrapper.findAll('.slot-stub')[1].attributes('data-state')).toBe('inherited')
    expect(wrapper.text()).toContain('儲存後套用群組值')
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', { values: [{ slotId: 'age', valueJson: null }], aliases: null })
    expect(wrapper.text()).not.toContain('儲存後套用群組值')
  })
})

describe('DbEntryView required error visibility', () => {
  const withEmptyName = ownValues.map((v) => (v.slotId === 'name' ? { ...v, valueJson: '""' } : v))
  const emptyNameSetup = { prepare: () => vi.mocked(listEntryValues).mockResolvedValue(withEmptyName) }

  it('does not show required errors right after load', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', emptyNameSetup)
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe('')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('shows the required error after a Save attempt', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', emptyNameSetup)
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe(requiredMessage())
  })

  it('shows the required error for a touched empty field', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', emptyNameSetup)
    wrapper.findAllComponents(SlotStub)[0].vm.$emit('update:modelValue', '')
    await flushPromises()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe(requiredMessage())
  })

  it('shows the required error after the field loses focus', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', emptyNameSetup)
    await wrapper.find('[data-slot="name"]').trigger('focusout')
    await flushPromises()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe(requiredMessage())
  })

  it('pushes one toast and focuses the first invalid field in slot order on Save', async () => {
    const requiredSlots = [
      slot('name', '全名', 'TEXT', 0, { required: true }),
      slot('age', '年齡', 'NUMBER', 1, { required: true }),
      slot('note', '簡介', 'LONG_TEXT', 2),
    ]
    const values = ownValues.map((v) => (v.slotId === 'name' || v.slotId === 'age' ? { ...v, valueJson: '""' } : v))
    const { wrapper } = await mountAt('/db/t-char/e1', {
      slotList: requiredSlots,
      prepare: () => vi.mocked(listEntryValues).mockResolvedValue(values),
    })
    const push = vi.spyOn(useToastStore(), 'push')
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    wrapper.findAllComponents(SlotStub)[2].vm.$emit('update:modelValue', '改過的簡介')
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith('此欄位為必填：全名 Required: 全名')
    expect(focus.mock.contexts[0]).toBe(wrapper.find('[data-slot="name"] input').element)
    focus.mockRestore()
  })

  it('pushes no toast when a required field is only touched and left empty', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', emptyNameSetup)
    const push = vi.spyOn(useToastStore(), 'push')
    await wrapper.find('[data-slot="name"]').trigger('focusout')
    await flushPromises()
    expect(push).not.toHaveBeenCalled()
  })

  it('pushes no toast when the form is valid and saves', async () => {
    vi.mocked(saveEntry).mockResolvedValue({ entry: entryFixture('e1'), values: ownValues, aliases: [] })
    const { wrapper } = await mountAt('/db/t-char/e1')
    const push = vi.spyOn(useToastStore(), 'push')
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })

  it('hides the errors again when another entry loads', async () => {
    const { wrapper, router } = await mountAt('/db/t-char/e1', emptyNameSetup)
    wrapper.findAllComponents(SlotStub)[1].vm.$emit('update:modelValue', 30)
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe(requiredMessage())
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)
    await router.push('/db/t-char/e2')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e2')
    expect(wrapper.findAll('.slot-stub')[0].attributes('data-error')).toBe('')
  })
})

describe('DbEntryView name and handle', () => {
  const named = (name: string, extra: Record<string, unknown> = {}) => ({
    ...entryFixture('e1'),
    name,
    ...extra,
  })

  it('commits the name once on blur, refreshes the header and keeps it out of the slot save', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    vi.mocked(setEntryName).mockResolvedValue({ entry: named('新名'), warning: null })
    await wrapper.find('.nf__input').setValue('新名')
    await wrapper.find('.nf__input').trigger('blur')
    await flushPromises()
    expect(setEntryName).toHaveBeenCalledTimes(1)
    expect(setEntryName).toHaveBeenCalledWith('e1', '新名')
    expect(wrapper.find('.eh__h1').text()).toBe('新名')
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('flags the handle field and shows one toast when a name commit falls back on the handle', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => vi.mocked(getEntry).mockImplementation(async (id) => ({ ...entryFixture(id), handleSync: true })),
    })
    const toast = useToastStore()
    vi.mocked(setEntryName).mockResolvedValue({ entry: named('新名', { handleSync: true }), warning: '代號已被使用，已改用備用代號' })
    await wrapper.find('.nf__input').setValue('新名')
    await wrapper.find('.nf__input').trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用，已改用備用代號', kind: 'error' })
    expect(wrapper.find('.hf__input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('.hf__input').element).toHaveProperty('value', 'e1')
  })

  it('toggles sync, disables the handle input and shows the synced handle', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    vi.mocked(setEntryHandleSync).mockResolvedValue({ entry: named('新名', { handle: '新名', handleSync: true }), warning: null })
    await wrapper.find('[role="switch"]').trigger('click')
    await flushPromises()
    expect(setEntryHandleSync).toHaveBeenCalledWith('e1', true)
    expect(wrapper.find('.hf__input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('.hf__input').element).toHaveProperty('value', '新名')
  })

  it('shows a sync warning as one toast and reverts the handle to the stored value', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const toast = useToastStore()
    vi.mocked(setEntryHandleSync).mockResolvedValue({ entry: named('林默'), warning: '代號已被使用，已改用備用代號' })
    await wrapper.find('[role="switch"]').trigger('click')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用，已改用備用代號', kind: 'error' })
    expect(wrapper.find('.hf__input').element).toHaveProperty('value', 'e1')
    expect(wrapper.find('.hf__input').attributes('aria-invalid')).toBe('true')
  })

  it('reverts a refused manual handle edit to the stored value with one toast', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    const toast = useToastStore()
    vi.mocked(setEntryHandle).mockRejectedValue({ code: 'invalid', message: '代號已被使用 Handle already in use' })
    await wrapper.find('.hf__input').setValue('Taken')
    await wrapper.find('.hf__input').trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '代號已被使用 Handle already in use', kind: 'error' })
    expect(wrapper.find('.hf__input').element).toHaveProperty('value', 'e1')
    expect(wrapper.find('.hf__input').attributes('aria-invalid')).toBe('true')
  })

  it('keeps the handle read-only for a group entry seen from a project, and offers a name override', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1', {
      prepare: () => vi.mocked(getEntry).mockImplementation(async (id) => entryFixture(id, 'group')),
    })
    expect(wrapper.find('.nf__input').attributes('readonly')).toBeDefined()
    expect(wrapper.find('.nf__state').text()).toContain('覆寫')
    expect(wrapper.find('.hf__input').attributes('readonly')).toBeDefined()
    expect(wrapper.find('[role="switch"]').attributes('disabled')).toBeDefined()
    await wrapper.find('.nf__input').setValue('Other')
    await wrapper.find('.nf__input').trigger('blur')
    await flushPromises()
    expect(setEntryName).not.toHaveBeenCalled()
    expect(setEntryNameOverride).not.toHaveBeenCalled()
  })
})

describe('DbEntryView project fields on a group entry', () => {
  const groupEntrySlots: Slot[] = [
    slot('name', '全名', 'TEXT', 0, { origin: 'group' }),
    slot('age', '年齡', 'NUMBER', 1, { origin: 'group' }),
    slot('nick', '外號', 'TEXT', 0, { origin: 'project' }),
    slot('motto', '座右銘', 'TEXT', 1, { origin: 'project', required: true }),
  ]

  const groupValues = [
    { slotId: 'name', valueJson: '"林默"', source: 'group' as const },
    { slotId: 'nick', valueJson: '"小林"', source: 'project' as const },
  ]

  function mountGroupEntry() {
    return mountAt('/db/t-char/e1', {
      realFields: true,
      slotList: groupEntrySlots,
      prepare: () => {
        useDbStore().types = [{ ...characters, source: 'group' }, factions]
        vi.mocked(getEntry).mockResolvedValue(entryFixture('e1', 'group'))
        vi.mocked(listEntryValues).mockResolvedValue(groupValues)
      },
    })
  }

  function cell(wrapper: Awaited<ReturnType<typeof mountGroupEntry>>['wrapper'], slotId: string) {
    const found = wrapper.find(`[data-slot="${slotId}"]`)
    if (!found.exists()) throw new Error(`no cell ${slotId}`)
    return found
  }

  it('renders project fields after group fields with the project tag', async () => {
    const { wrapper } = await mountGroupEntry()
    expect(wrapper.findAll('[data-slot]').map((c) => c.attributes('data-slot'))).toEqual(['name', 'age', 'nick', 'motto'])
    expect(cell(wrapper, 'nick').find('.ob--project').text()).toBe('專案 Project')
    expect(cell(wrapper, 'motto').find('.ob--project').text()).toBe('專案 Project')
    expect(cell(wrapper, 'name').find('.ob--project').exists()).toBe(false)
  })

  it('shows project fields editable with no override control and no group marker', async () => {
    const { wrapper } = await mountGroupEntry()
    expect(cell(wrapper, 'nick').find('.nl-slot__state button').exists()).toBe(false)
    expect(cell(wrapper, 'nick').findAll('button').map((b) => b.text())).toEqual([])
    expect(cell(wrapper, 'nick').find('input').attributes('disabled')).toBeUndefined()
    expect(cell(wrapper, 'nick').text()).not.toContain('↓')
    expect(cell(wrapper, 'name').find('button').text()).toBe('覆寫 Override')
  })

  it('saves edited project fields as plain values without an override', async () => {
    vi.mocked(saveEntry).mockResolvedValue({ entry: entryFixture('e1', 'group'), values: [], aliases: [] })
    const { wrapper } = await mountGroupEntry()
    await cell(wrapper, 'nick').find('input').setValue('小林子')
    await cell(wrapper, 'motto').find('input').setValue('凡事向前')
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [
        { slotId: 'nick', valueJson: '"小林子"' },
        { slotId: 'motto', valueJson: '"凡事向前"' },
      ],
      aliases: null,
    })
  })

  it('blocks save on an empty required project field and marks it invalid', async () => {
    const { wrapper } = await mountGroupEntry()
    await cell(wrapper, 'nick').find('input').setValue('小林子')
    await flushPromises()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
    expect(cell(wrapper, 'motto').find('.nl-slot__field--invalid').exists()).toBe(true)
    expect(useToastStore().current).not.toBeNull()
  })
})


describe('DbEntryView at a reduced interface level', () => {
  const labels = (wrapper: Awaited<ReturnType<typeof mountAt>>['wrapper']) => wrapper.findAll('.slot-stub').map((s) => s.attributes('data-label'))
  const at = (level: InterfaceLevel) =>
    mountAt('/db/t-char/e1', {
      prepare: () => {
        useSettingsStore().interfaceLevel = level
        vi.mocked(listEntryValues).mockResolvedValue(ownValues.filter((v) => v.slotId === 'age'))
      },
    })

  it('shows every field at the first level, without the handle and the width grips', async () => {
    const { wrapper } = await at('tidy')
    expect(labels(wrapper)).toHaveLength(4)
    expect(wrapper.find('.hf').exists()).toBe(false)
    expect(wrapper.find('.dbe-entry__grip').exists()).toBe(false)
  })

  it('keeps what is required or filled and the first long text, and folds the rest', async () => {
    const { wrapper } = await at('simple')
    expect(labels(wrapper)).toEqual(['全名', '年齡', '簡介'])
    await wrapper.get('.dbe-entry__rest').trigger('click')
    expect(labels(wrapper)).toEqual(['全名', '年齡', '簡介', '所屬勢力'])
  })

  it('keeps a field that is emptied while it is being edited', async () => {
    const { wrapper } = await at('simple')
    wrapper.findAllComponents(SlotStub)[1]!.vm.$emit('update:modelValue', null)
    await flushPromises()
    expect(labels(wrapper)).toContain('年齡')
  })

  it('does not list the empty fields at the last level', async () => {
    const { wrapper } = await at('minimal')
    expect(labels(wrapper)).toEqual(['全名', '年齡', '簡介'])
    expect(wrapper.find('.dbe-entry__rest').exists()).toBe(false)
  })
})

it('saves a long text while it is still being typed, with its links', async () => {
  vi.mocked(convertLiteralMentions).mockImplementation(async (texts) => texts.map((text) => text.replace('{{ann}}', '\uE000e:e2\uE001')))
  vi.mocked(saveEntry).mockResolvedValue({ entry: entryFixture('e1'), values: ownValues } as never)
  const { wrapper } = await mountAt('/db/t-char/e1')
  wrapper.findAllComponents(SlotStub)[2]!.vm.$emit('update:modelValue', '等 {{ann}}')
  await flushPromises()
  expect(useDirtyStore().isDirty).toBe(true)
  await useDirtyStore().saveAll()
  expect(vi.mocked(saveEntry).mock.calls[0]![1].values).toEqual([{ slotId: 'note', valueJson: JSON.stringify('等 \uE000e:e2\uE001') }])
})
