import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { PRIMARY_KEY, SECONDARY_KEY } from '@/i18n/language'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getSetting, listRegistryProjects, setSetting } from '@/api/registry'
import { getEntryNames, getTypeCounts, listEntrySummaries, type EntryName, type EntrySummary } from '@/api/summary'
import { createEvent, listLanes, type Event, type Lane } from '@/api/timeline'
import { createEntry, listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import EntryList from './EntryList.vue'
import { menuItems } from '@/bodyPopups'

vi.mock('@/api/world')
vi.mock('@/api/summary')
vi.mock('@/api/registry')
vi.mock('@/api/timeline')

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'group',
}

const titleSlot: Slot = {
  id: 's1',
  typeId: 't-char',
  name: '稱號',
  kind: 'TEXT',
  required: false,
  showInList: true,
  optionsJson: null,
  sort: 0,
  systemKey: null,
  system: false,
}

const hiddenSlot: Slot = { ...titleSlot, id: 's2', name: '隱藏', showInList: false, sort: 1 }

function entry(id: string, name: string, extra: Partial<EntrySummary> = {}): EntrySummary {
  return {
    id,
    typeId: 't-char',
    handle: id,
    handleConflict: false,
    source: 'own',
    name,
    listValues: [],
    mentionCount: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }
}

const sample: EntrySummary[] = [
  entry('e1', '林默', { mentionCount: 42, updatedAt: 3, createdAt: 1, listValues: [{ slotId: 's1', valueJson: '"主角"' }] }),
  entry('e2', '沈舟', { source: 'group', mentionCount: 31, updatedAt: 2, createdAt: 4, listValues: [{ slotId: 's1', valueJson: '"同伴"' }] }),
  entry('e3', '蘇禾', { source: 'overridden', mentionCount: 18, updatedAt: 1, createdAt: 2, listValues: [{ slotId: 's1', valueJson: '"稽查"' }] }),
  entry('e4', '阿潮', { mentionCount: 4, updatedAt: 4, createdAt: 3 }),
]

const stub = { render: () => null }

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
}

// Menus and tips open on the body, so every list is unmounted after its test.
enableAutoUnmount(afterEach)

async function setup(
  path = '/db/t-char',
  options: {
    summaries?: EntrySummary[]
    slots?: Slot[]
    kind?: 'project' | 'group'
    names?: EntryName[]
    groupStatus?: 'attached' | null
    attach?: boolean
    types?: EffectiveType[]
  } = {},
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = {
    kind: options.kind ?? 'project',
    path: '/p',
    id: 'p1',
    name: 'N',
    groupStatus: options.groupStatus ?? null,
    groupId: null,
    groupFolder: options.groupStatus ? '/g/world' : null,
  }
  vi.mocked(listRegistryProjects).mockResolvedValue([])
  const types = options.types ?? [characters, factions]
  vi.mocked(listTypes).mockResolvedValue(types)
  vi.mocked(getTypeCounts).mockResolvedValue([{ typeId: 't-char', count: 24, inherited: 6 }])
  vi.mocked(listSlots).mockResolvedValue(options.slots ?? [titleSlot, hiddenSlot])
  vi.mocked(listEntrySummaries).mockResolvedValue(options.summaries ?? sample)
  vi.mocked(getEntryNames).mockResolvedValue(options.names ?? [])
  const db = useDbStore()
  db.types = types
  db.counts = { 't-char': 24 }
  db.inheritedCounts = { 't-char': 6 }
  const router = makeRouter()
  await router.push(path)
  await router.isReady()
  const wrapper = mount(EntryList, {
    global: { plugins: [pinia, router] },
    ...(options.attach ? { attachTo: document.body } : {}),
  })
  await flushPromises()
  return { wrapper, router, db }
}

function rowNames(wrapper: { findAll: (s: string) => { text: () => string }[] }) {
  return wrapper.findAll('.el__row .nl-item__name').map((el) => el.text().split(/\s/)[0])
}

function button(wrapper: { findAll: (s: string) => { text: () => string; trigger: (e: string) => Promise<void> }[] }, text: string) {
  const found = wrapper.findAll('button').find((b) => b.text().includes(text))
  if (!found) throw new Error(`no button ${text}`)
  return found
}

async function pickMenu(wrapper: ReturnType<typeof mount>, menu: string, item: string) {
  await button(wrapper, menu).trigger('click')
  const option = menuItems().find((o) => o.text().includes(item))
  await option!.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('EntryList header', () => {
  it('shows the type name and the entry count', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('h1').text()).toBe('角色')
    expect(wrapper.text()).toContain('24 ENTRIES')
  })

  it('selects the type from the route on mount', async () => {
    await setup()
    expect(listEntrySummaries).toHaveBeenCalledWith('t-char')
    expect(listSlots).toHaveBeenCalledWith('t-char')
  })

  it('reselects when the route type changes', async () => {
    const { router } = await setup()
    vi.mocked(listEntrySummaries).mockClear()
    await router.push('/db/t-fac')
    await flushPromises()
    expect(listEntrySummaries).toHaveBeenCalledWith('t-fac')
  })
})

describe('EntryList inherited counts', () => {
  it('shows the inherited count next to the total in the header', async () => {
    const { wrapper } = await setup()
    const inherited = wrapper.find('.el__inherited--head')
    expect(inherited.text()).toBe('6 INHERITED')
    expect(inherited.attributes('aria-label')).toBe('繼承自群組 6 個 Inherited from the group')
    expect(wrapper.find('.el__count').text()).toBe('24 ENTRIES')
  })

  it('draws no arrow icon in the header count', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('.el__heading svg').exists()).toBe(false)
  })

  it('draws the entry focus ring inset so it stays inside the list', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/EntryList.vue'), 'utf8')
    expect(sfc).toMatch(
      /\.el__card:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)[^}]*outline-offset:\s*-2px/,
    )
  })

  it('keeps 新增條目 beside the title and wraps the counts under it instead', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/EntryList.vue'), 'utf8')
    expect(sfc).toMatch(/\.el__head \{[^}]*flex-wrap:\s*nowrap/)
    expect(sfc).toMatch(/\.el__heading \{[^}]*flex-wrap:\s*wrap/)
    expect(sfc).toMatch(/\.el__create \{[^}]*flex:\s*none/)
  })

  it('keeps table names and sources on one line', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/EntryList.vue'), 'utf8')
    expect(sfc).toMatch(/\.el__table td\.el__fixed \{[^}]*white-space:\s*nowrap/)
    expect(sfc).toMatch(/\.el__table th \{[^}]*white-space:\s*nowrap/)
  })

  it('hides the header inherited count when it is zero', async () => {
    const { wrapper, db } = await setup()
    db.inheritedCounts = { 't-char': 0 }
    await flushPromises()
    expect(wrapper.find('.el__inherited').exists()).toBe(false)
  })

  it('shows each group total and the inherited count only for groups with inherited items', async () => {
    const { wrapper } = await setup()
    await pickMenu(wrapper, '分組', '來源')
    const heads = wrapper.findAll('.el__group-title')
    expect(heads[0].find('.el__group-total').text()).toBe('2')
    expect(heads[0].find('.el__inherited').exists()).toBe(false)
    expect(heads[1].find('.el__group-total').text()).toBe('1')
    expect(heads[1].find('.el__inherited').text()).toBe('1')
    expect(heads[1].find('.el__inherited').attributes('title')).toBe('繼承自群組 1 個 Inherited from the group')
    expect(heads[2].find('.el__inherited').text()).toBe('1')
  })
})

describe('EntryList conflict marker', () => {
  it('marks a row whose handle conflicts with a group entry', async () => {
    const summaries = [entry('e1', '林默', { handleConflict: true }), entry('e2', '沈舟')]
    const { wrapper } = await setup('/db/t-char', { summaries })
    const marker = wrapper.find('[title="群組有另一個條目使用相同代號 Another entry in the group uses this handle"]')
    expect(marker.text()).toBe('代號衝突 Handle conflict')
    const rowText = (name: string) => wrapper.findAll('.el__row').find((r) => r.text().includes(name))!.text()
    expect(rowText('林默')).toContain('代號衝突')
    expect(rowText('沈舟')).not.toContain('代號衝突')
  })
})

describe('EntryList rows', () => {
  it('renders a row per entry with its list value as subtitle', async () => {
    const { wrapper } = await setup()
    expect(rowNames(wrapper)).toEqual(['沈舟', '林默', '阿潮', '蘇禾'])
    expect(withTips(wrapper)).toContain('主角')
    expect(withTips(wrapper)).not.toContain('隱藏')
  })

  it('shows mention counts', async () => {
    const { wrapper } = await setup()
    const counts = wrapper.findAll('.el__row .el__mentions').map((c) => c.text())
    expect(counts).toEqual(['31', '42', '4', '18'])
  })

  it('marks group and overridden entries with text markers', async () => {
    const { wrapper } = await setup()
    expect(wrapper.text()).toContain('群組 Group')
    expect(wrapper.text()).toContain('● 覆寫')
  })

  it('marks the row for the entry in the URL as the current page', async () => {
    const { wrapper } = await setup('/db/t-char/e1')
    const current = wrapper.findAll('.el__row').filter((r) => r.attributes('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].text()).toContain('林默')
  })

  it('navigates to the entry when a row is selected', async () => {
    const { wrapper, router } = await setup()
    await wrapper.findAll('.el__row')[1].trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1')
  })

  it('resolves relation names before showing the subtitle', async () => {
    const relation: Slot = { ...titleSlot, id: 'r1', name: '勢力', kind: 'RELATION', optionsJson: '{"targetTypeId":null,"multiple":false}' }
    const summaries = [entry('e1', '林默', { listValues: [{ slotId: 'r1', valueJson: '"e9"' }] })]
    const names = [{ id: 'e9', handle: 'e9', name: '灰港商會', typeId: 't-fac', source: 'own' as const }]
    const { wrapper, db } = await setup('/db/t-char', { slots: [relation], summaries, names })
    expect(getEntryNames).toHaveBeenCalledWith(['e9'])
    expect(db.names.e9).toBe('灰港商會')
    expect(withTips(wrapper)).toContain('灰港商會')
  })
})

/** The page text and the row tips, which live on the body. */
function withTips(wrapper: VueWrapper): string {
  const tips = wrapper.findAll('.el__row').map((row) => [...document.querySelectorAll(`[id="${row.attributes('aria-describedby')}"]`)].at(-1)?.textContent ?? '')
  return [wrapper.text(), ...tips].join(' ')
}

describe('EntryList handle', () => {
  it('shows the handle after the name in own, group and overridden rows', async () => {
    const summaries = [
      entry('e1', '林默', { handle: 'lin-mo' }),
      entry('e2', '沈舟', { handle: 'shen-zhou', source: 'group' }),
      entry('e3', '蘇禾', { handle: 'su-he', source: 'overridden' }),
    ]
    const { wrapper } = await setup('/db/t-char', { summaries })
    const handles = wrapper.findAll('.el__row .nl-item__end').map((h) => h.text())
    expect([...handles].sort()).toEqual(['@lin-mo', '@shen-zhou', '@su-he'])
    const rowFor = (name: string) => wrapper.findAll('.el__row').find((r) => r.text().includes(name))!
    expect(rowFor('沈舟').find('.nl-item__end').text()).toBe('@shen-zhou')
    expect(rowFor('蘇禾').find('.nl-item__end').text()).toBe('@su-he')
  })

  it('puts the handle in the row accessible text after the name', async () => {
    const { wrapper } = await setup('/db/t-char', { summaries: [entry('e1', '林默', { handle: 'lin-mo' })] })
    const link = wrapper.find('.el__row')
    expect(link.text()).toContain('林默')
    expect(link.text()).toContain('@lin-mo')
    expect(wrapper.find('.el__row .nl-item__name').text()).toBe('林默')
  })

  it('moves the slot summary and mention count into the row tip', async () => {
    const { wrapper } = await setup()
    // The row names its tip, which lives on the body.
    const id = wrapper.find('.el__row').attributes('aria-describedby')
    const tip = [...document.querySelectorAll(`[id="${id}"]`)].at(-1)!
    expect(tip.textContent).toContain('沈舟')
    expect(tip.textContent).toContain('@e2')
    expect(tip.textContent).toContain('同伴')
    expect(tip.textContent).toMatch(/提及 \d+ 次/)
  })

  it('finds an entry by its handle, as the graph and the mention list do', async () => {
    const { wrapper } = await setup('/db/t-char', { summaries: [entry('e1', '林默', { handle: 'lin-mo' })] })
    await wrapper.find('input[type="search"]').setValue('lin-mo')
    expect(wrapper.findAll('.el__row')).toHaveLength(1)
  })
})

describe('EntryList search', () => {
  it('filters names case-insensitively', async () => {
    const summaries = [entry('e1', 'Alpha'), entry('e2', 'beta'), entry('e3', 'alphabet')]
    const { wrapper } = await setup('/db/t-char', { summaries })
    await wrapper.find('input[type="search"]').setValue('ALPHA')
    expect(rowNames(wrapper)).toEqual(['Alpha', 'alphabet'])
  })

  it('shows a no-match message when nothing matches', async () => {
    const { wrapper } = await setup()
    await wrapper.find('input[type="search"]').setValue('不存在')
    expect(wrapper.text()).toContain('沒有符合的條目')
    expect(wrapper.findAll('.el__row')).toHaveLength(0)
  })

  it('labels the search input', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('input[type="search"]').attributes('aria-label')).toBe('搜尋條目 Search')
  })
})

describe('EntryList ViewBar', () => {
  it('sorts by name by default', async () => {
    const { wrapper } = await setup()
    expect(rowNames(wrapper)).toEqual(['沈舟', '林默', '阿潮', '蘇禾'])
  })

  it('sorts by mention count', async () => {
    const { wrapper } = await setup()
    await pickMenu(wrapper, '排序', '提及次數')
    expect(rowNames(wrapper)).toEqual(['林默', '沈舟', '蘇禾', '阿潮'])
  })

  it('groups by source', async () => {
    const { wrapper } = await setup()
    await pickMenu(wrapper, '分組', '來源')
    const titles = wrapper.findAll('.el__group-title > span:first-child').map((t) => t.text())
    expect(titles).toEqual(['自有 Own', '群組 Group', '覆寫 Overridden'])
  })

  it('groups by a list slot using the summarized value', async () => {
    const { wrapper } = await setup()
    await pickMenu(wrapper, '分組', '稱號')
    const titles = wrapper.findAll('.el__group-title > span:first-child').map((t) => t.text())
    expect(titles).toEqual(['同伴', '主角', '稽查', '未填 Empty'])
  })

  it('does not offer hidden slots as group options', async () => {
    const { wrapper } = await setup()
    await button(wrapper, '分組').trigger('click')
    const labels = menuItems().map((o) => o.text())
    expect(labels.some((l) => l.includes('隱藏'))).toBe(false)
  })

  it('switches to the grid view', async () => {
    const { wrapper } = await setup()
    await wrapper.find('[role="radio"][aria-label="格狀 Grid"]').trigger('click')
    expect(wrapper.findAll('.el__card')).toHaveLength(4)
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('switches to the table view with name, source, mention and list columns', async () => {
    const { wrapper } = await setup()
    await wrapper.find('[role="radio"][aria-label="表格 Table"]').trigger('click')
    const headers = wrapper.findAll('th').map((th) => th.text())
    expect(headers).toEqual(['名稱 Name', '來源 Source', '提及 Mentions', '稱號'])
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
  })
})

describe('EntryList layout', () => {
  it('lays the list view out as one column', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/EntryList.vue'), 'utf8')
    expect(sfc).toMatch(/\.el__list\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  })

  it('keeps the grid view at two columns', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/EntryList.vue'), 'utf8')
    expect(sfc).toMatch(/\.el__grid\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);?\s*\}/)
  })
})

describe('EntryList remembered view', () => {
  it('saves a view change under the project and the type', async () => {
    const { wrapper } = await setup()
    await wrapper.find('[role="radio"][aria-label="格狀 Grid"]').trigger('click')
    expect(setSetting).toHaveBeenCalledWith('dbView.p1.t-char', expect.stringContaining('"view":"grid"'))
  })

  it('returns to the group, sort and view saved for a type after switching types', async () => {
    const { wrapper, router } = await setup()
    await pickMenu(wrapper, '分組', '來源')
    await pickMenu(wrapper, '排序', '提及次數')
    await wrapper.find('[role="radio"][aria-label="格狀 Grid"]').trigger('click')
    await router.push('/db/t-fac')
    await flushPromises()
    expect(wrapper.find('.el__grid').exists()).toBe(false)
    await router.push('/db/t-char')
    await flushPromises()
    expect(wrapper.findAll('.el__card')).toHaveLength(4)
    expect(wrapper.findAll('.el__group-title')).toHaveLength(3)
    expect(wrapper.find('.el__mentions').text()).toBe('42')
  })

  it('restores the saved choice when the list opens', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) =>
      key === 'dbView.p1.t-char' ? '{"group":"source","sort":"name","view":"table"}' : null,
    )
    const { wrapper } = await setup()
    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.findAll('.el__group-title')).toHaveLength(3)
  })

  it('shows the whole list when the saved group slot no longer exists', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) =>
      key === 'dbView.p1.t-char' ? '{"group":"gone","sort":"name","view":"list"}' : null,
    )
    const { wrapper } = await setup()
    expect(wrapper.findAll('.el__group-title')).toHaveLength(0)
    expect(rowNames(wrapper)).toHaveLength(4)
  })
})

describe('EntryList create', () => {
  it('creates a primary alias entry, refreshes, and opens it', async () => {
    vi.mocked(createEntry).mockResolvedValue({ id: 'e-new', typeId: 't-char', handle: 'e-new', name: '', source: 'own', handleSync: false, createdAt: 0, updatedAt: 0 })
    const { wrapper, router, db } = await setup()
    const refresh = vi.spyOn(db, 'refresh')
    await button(wrapper, '新增條目').trigger('click')
    await flushPromises()
    expect(createEntry).toHaveBeenCalledWith('t-char', '新條目')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/db/t-char/e-new')
  })

  it('pushes a toast and no inline error when creating fails', async () => {
    vi.mocked(createEntry).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const { wrapper, router } = await setup()
    const toast = useToastStore()
    await button(wrapper, '新增條目').trigger('click')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(router.currentRoute.value.path).toBe('/db/t-char')
  })
})

const events: EffectiveType = {
  entryType: { id: 't-event', name: '事件', color: 'entity-event', shape: 'square', sort: 2, systemKey: 'event', undeletable: true },
  source: 'own',
}

describe('EntryList event type', () => {
  const newEntryButton = (wrapper: VueWrapper) => wrapper.findAll('button').find((b) => b.text().includes('新增條目'))!
  const lane = (id: string, rulesetId: string) => ({ id, name: id, sort: 0, shape: 'circle', color: null, origin: 'own', rulesetId }) as Lane

  it('makes an event with no lane or date on the calendar of the top lane, and opens it', async () => {
    vi.mocked(listLanes).mockResolvedValue([lane('l1', 'dune'), lane('l2', 'gregorian')])
    vi.mocked(createEvent).mockResolvedValue({ id: 'ev-new' } as Event)
    const { wrapper, router } = await setup('/db/t-event', { types: [characters, factions, events] })
    expect(newEntryButton(wrapper).attributes('aria-disabled')).toBeUndefined()
    await newEntryButton(wrapper).trigger('click')
    await flushPromises()
    expect(createEvent).toHaveBeenCalledWith({ title: '新事件', laneId: null, rulesetId: 'dune', start: null, end: null, precision: null })
    expect(createEntry).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toContain('ev-new')
  })

  it('uses the Gregorian calendar when there is no lane', async () => {
    vi.mocked(listLanes).mockResolvedValue([])
    vi.mocked(createEvent).mockResolvedValue({ id: 'ev-new' } as Event)
    const { wrapper } = await setup('/db/t-event', { types: [characters, factions, events] })
    await newEntryButton(wrapper).trigger('click')
    await flushPromises()
    expect(vi.mocked(createEvent).mock.calls[0]![0].rulesetId).toBe('gregorian')
  })
})

describe('EntryList states', () => {
  it('shows the empty state when the type has no entries', async () => {
    const { wrapper } = await setup('/db/t-char', { summaries: [] })
    expect(wrapper.text()).toContain('尚無條目。按「新增條目」開始。')
  })

  it('shows a loading message while entries load', async () => {
    const { wrapper, db } = await setup('/db/t-char', { summaries: [] })
    db.loading = true
    await flushPromises()
    expect(wrapper.text()).toContain('載入中')
  })

  it('shows a not-found message with a link to the first type for an unknown type', async () => {
    const { wrapper } = await setup('/db/nope')
    expect(wrapper.text()).toContain('找不到這個類型')
    const link = wrapper.findAll('a').find((a) => a.text().includes('回到第一個類型'))
    expect(link?.attributes('href')).toBe('/db/t-char')
  })

  it('links group session entries under the group prefix', async () => {
    const { wrapper } = await setup('/group/db/t-char', { kind: 'group' })
    expect(wrapper.findAll('.el__row')[0].attributes('href')).toBe('/group/db/t-char/e2')
  })
})

describe('EntryList language', () => {
  it('shows English-only labels when the primary is English and the secondary is off', async () => {
    localStorage.setItem(PRIMARY_KEY, 'en')
    localStorage.setItem(SECONDARY_KEY, 'off')
    try {
      const { wrapper } = await setup('/db/t-char', { summaries: [entry('e1', '林默')] })
      expect(wrapper.text()).toContain('New entry')
      expect(wrapper.text()).not.toContain('新增條目')
    } finally {
      localStorage.setItem(PRIMARY_KEY, 'zh-Hant')
      localStorage.setItem(SECONDARY_KEY, 'en')
    }
  })
})

describe('EntryList context menu', () => {
  function rowFor(wrapper: VueWrapper, name: string) {
    const row = wrapper.findAll('.el__row').find((r) => r.text().includes(name))
    if (!row) throw new Error(`no row ${name}`)
    return row
  }

  function menuEl(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>('[role="menu"]')
  }

  function labelOf(el: Element): string {
    return el.querySelector('.ecm__label')?.textContent ?? ''
  }

  function menuText(): string {
    return Array.from(document.body.querySelectorAll('[role="menuitem"]')).map(labelOf).join(' | ')
  }

  function menuItem(text: string): HTMLButtonElement {
    const item = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((el) =>
      labelOf(el).includes(text),
    )
    if (!item) throw new Error(`no menu item ${text}`)
    return item
  }

  function contextAt(el: Element, x = 40, y = 50): boolean {
    return el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
  }

  function key(el: Element, k: string, init: KeyboardEventInit = {}): boolean {
    return el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
  }

  it('opens on right-click of a list row and prevents the native menu', async () => {
    const { wrapper } = await setup('/db/t-char')
    const row = rowFor(wrapper, '林默')
    expect(contextAt(row.element)).toBe(false)
    await flushPromises()
    expect(menuEl()).not.toBeNull()
    expect(menuText()).toContain('複製代號')
  })

  it('keeps the native menu outside entry rows', async () => {
    const { wrapper } = await setup('/db/t-char')
    expect(contextAt(wrapper.find('.el__search').element)).toBe(true)
    expect(contextAt(wrapper.find('.el__title').element)).toBe(true)
    await flushPromises()
    expect(menuEl()).toBeNull()
  })

  it('opens on right-click of grid cards and table rows', async () => {
    const { wrapper } = await setup('/db/t-char')
    await wrapper.find('[role="radio"][aria-label="格狀 Grid"]').trigger('click')
    contextAt(wrapper.findAll('.el__card')[0].element)
    await flushPromises()
    expect(menuEl()).not.toBeNull()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await wrapper.find('[role="radio"][aria-label="表格 Table"]').trigger('click')
    contextAt(wrapper.find('tbody tr').element)
    await flushPromises()
    expect(menuEl()).not.toBeNull()
  })

  it('opens from the keyboard with the ContextMenu key and Shift+F10, and focuses the first item', async () => {
    const { wrapper } = await setup('/db/t-char', { attach: true })
    const link = rowFor(wrapper, '林默').element as HTMLElement
    link.focus()
    expect(key(link, 'F10')).toBe(true)
    await flushPromises()
    expect(menuEl()).toBeNull()
    expect(key(link, 'F10', { shiftKey: true })).toBe(false)
    await flushPromises()
    expect(document.activeElement).toBe(menuItem('複製代號'))
    wrapper.unmount()
  })

  it('moves focus through the items with arrows and Home/End', async () => {
    const { wrapper } = await setup('/db/t-char', { attach: true })
    const link = rowFor(wrapper, '林默').element as HTMLElement
    link.focus()
    key(link, 'ContextMenu')
    await flushPromises()
    key(menuEl()!, 'End')
    expect(document.activeElement?.textContent).toContain('刪除')
    key(menuEl()!, 'ArrowDown')
    expect(document.activeElement?.textContent).toContain('複製代號')
    wrapper.unmount()
  })

  it('closes on Escape and returns focus to the row link', async () => {
    const { wrapper } = await setup('/db/t-char', { attach: true })
    const link = rowFor(wrapper, '林默').element as HTMLElement
    link.focus()
    key(link, 'ContextMenu')
    await flushPromises()
    key(menuEl()!, 'Escape')
    await flushPromises()
    expect(menuEl()).toBeNull()
    expect(document.activeElement).toBe(link)
    wrapper.unmount()
  })

  it('closes on an outside press without taking focus', async () => {
    const { wrapper } = await setup('/db/t-char', { attach: true })
    const link = rowFor(wrapper, '林默').element as HTMLElement
    link.focus()
    contextAt(link)
    await flushPromises()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(menuEl()).toBeNull()
    expect(document.activeElement).not.toBe(link)
    wrapper.unmount()
  })

  it('keeps one menu open at a time', async () => {
    const { wrapper } = await setup('/db/t-char')
    contextAt(rowFor(wrapper, '林默').element)
    await flushPromises()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    contextAt(rowFor(wrapper, '沈舟').element)
    await flushPromises()
    expect(document.body.querySelectorAll('[role="menu"]')).toHaveLength(1)
  })

  it('anchors to the row when the event has no pointer position', async () => {
    const { wrapper } = await setup('/db/t-char')
    const row = rowFor(wrapper, '林默').element
    // The row's link is where focus goes back, so the menu anchors to it.
    row.getBoundingClientRect = () => ({ left: 40, top: 100, right: 240, bottom: 128 }) as DOMRect
    contextAt(row, 0, 0)
    await flushPromises()
    expect([menuEl()?.style.left, menuEl()?.style.top]).toEqual(['40px', '128px'])
  })

  it('copies the handle and confirms through the toast', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { wrapper } = await setup('/db/t-char')
    contextAt(rowFor(wrapper, '林默').element)
    await flushPromises()
    menuItem('複製代號').click()
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('{{e1}}')
    expect(useToastStore().current?.kind).toBe('success')
    expect(menuEl()).toBeNull()
  })

  it('shows delete for an own entry and deletes it after confirmation', async () => {
    const { wrapper, db } = await setup('/db/t-char')
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    contextAt(rowFor(wrapper, '林默').element)
    await flushPromises()
    menuItem('刪除').click()
    await flushPromises()
    useConfirmStore().answer(true)
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('e1')
  })

  it('keeps delete for a group entry as a disabled item that explains why and does not delete', async () => {
    const { wrapper, db } = await setup('/db/t-char')
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    contextAt(rowFor(wrapper, '沈舟').element)
    await flushPromises()
    const item = menuItem('刪除')
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toContain('群組條目不能在專案中刪除')
    item.click()
    await flushPromises()
    expect(useConfirmStore().request).toBeNull()
    expect(remove).not.toHaveBeenCalled()
  })

  it('goes to the group View for a group entry when the group is attached', async () => {
    const { wrapper } = await setup('/db/t-char', { groupStatus: 'attached' })
    const open = vi.spyOn(useSessionStore(), 'openGroup').mockResolvedValue(true)
    contextAt(rowFor(wrapper, '沈舟').element)
    await flushPromises()
    menuItem('切換到群組 View').click()
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
  })

  it('disables the group switch for an own entry, with the reason', async () => {
    const { wrapper } = await setup('/db/t-char', { groupStatus: 'attached' })
    contextAt(rowFor(wrapper, '林默').element)
    await flushPromises()
    expect(menuItem('切換到群組 View').getAttribute('aria-disabled')).toBe('true')
    expect(menuText()).toContain('切換到群組 View')
  })
})
