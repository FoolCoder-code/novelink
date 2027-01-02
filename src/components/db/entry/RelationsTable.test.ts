import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getEntryNames } from '@/api/summary'
import {
  addRelationAlias,
  createRelation,
  deleteRelation,
  deleteRelationAlias,
  inheritEntryRelations,
  isEntryRelationsInherited,
  listRelationAliases,
  listRelationEnds,
  listRelationKinds,
  listSharedAliases,
  setSharedAlias,
  previewRestoreEntryRelations,
  renameRelationAlias,
  restoreEntryRelations,
  setRelationAliasesEnabled,
  setRelationBidirectional,
  updateRelationKind,
  type Relation,
  type RelationAlias,
  type RelationEnds,
} from '@/api/timeline'
import type { EffectiveType } from '@/api/world'
import type { EntryRef } from '@/components/slots/types'
import ViewBar from '@/components/db/ViewBar.vue'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import RelationsTable from './RelationsTable.vue'
import tableSource from './RelationsTable.vue?raw'
import aliasListSource from './AliasList.vue?raw'

vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')

const characterType: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}
const factionType: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'own',
}

const relations: Relation[] = [
  { id: 'r1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '隸屬', createdAt: 2, bidirectional: false, aliasesEnabled: true },
  { id: 'r2', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '同伴', createdAt: 1, bidirectional: true, aliasesEnabled: true },
]

const names = [
  { id: 'e1', handle: 'mo', name: '林默', typeId: 't-char', source: 'own' as const },
  { id: 'e2', handle: 'e2', name: '灰港商會', typeId: 't-fac', source: 'own' as const },
  { id: 'e3', handle: 'e3', name: '沈舟', typeId: 't-char', source: 'own' as const },
]

const kindList = ['隸屬', '同伴', '上級', '僱用']

const stub = { render: () => null }

// Mirrors relation_ends / holding_side: the target always holds target values, the source only when two-way.
function endOf(relation: Relation): RelationEnds {
  const iAmSource = relation.sourceEntryId === 'e1'
  const ownSide = relation.origin === 'group' ? null : iAmSource ? (relation.bidirectional ? 'source' : null) : 'target'
  const otherSide = iAmSource ? 'target' : relation.bidirectional ? 'source' : null
  return { relation, ownSide, otherSide }
}

function relationAliases(id: string): RelationAlias[] {
  if (id === 'r1') {
    return [
      { id: 'ra1', relationId: 'r1', text: '商會信差', sort: 0, side: 'target' },
      { id: 'ra1b', relationId: 'r1', text: '港邊人', sort: 1, side: 'target' },
    ]
  }
  if (id === 'r2') {
    return [
      { id: 'ra2s', relationId: 'r2', text: '舊友', sort: 0, side: 'source' },
      { id: 'ra2t', relationId: 'r2', text: '老夥伴', sort: 0, side: 'target' },
    ]
  }
  if (id === 'r5') return [{ id: 'ra5', relationId: 'r5', text: '上司', sort: 0, side: 'target' }]
  return []
}

// r1 and r5 join 林默 and 灰港商會 in both directions; r6 joins 林默 and 沈舟 in between them.
const pairRelations: Relation[] = [
  { id: 'r1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '隸屬', createdAt: 1, bidirectional: false, aliasesEnabled: true },
  { id: 'r6', sourceEntryId: 'e1', targetEntryId: 'e3', kind: '同伴', createdAt: 2, bidirectional: false, aliasesEnabled: true },
  { id: 'r5', sourceEntryId: 'e2', targetEntryId: 'e1', kind: '長官', createdAt: 3, bidirectional: false, aliasesEnabled: true },
]

interface MountOptions {
  kind?: 'project' | 'group'
  search?: EntryRef[]
  inheritable?: boolean
  entryId?: string
}

async function mountTable({ kind = 'project', search = [], inheritable = false, entryId = 'e1' }: MountOptions = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const pushError = vi.spyOn(useToastStore(), 'pushError')
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = [characterType, factionType]
  vi.spyOn(db.lookup, 'search').mockResolvedValue(search)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
  const wrapper = mount(RelationsTable, {
    props: { entryId, handle: 'mo', inheritable },
    global: { plugins: [pinia, router] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, db, pushError, confirm: useConfirmStore() }
}

function kindInput(wrapper: VueWrapper, kind: string) {
  return wrapper.findAll('input[aria-label="種類 Kind"]').find((i) => (i.element as HTMLInputElement).value === kind)
}

function rowFor(wrapper: VueWrapper, kind: string) {
  return wrapper.findAll('tbody tr').find((tr) => tr.findAll('input[aria-label="種類 Kind"]').some((i) => (i.element as HTMLInputElement).value === kind))
}

function waitForDebounce() {
  return new Promise((resolve) => setTimeout(resolve, 220))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listRelationEnds).mockResolvedValue(relations.map(endOf))
  vi.mocked(listRelationAliases).mockImplementation((id) => Promise.resolve(relationAliases(id)))
  vi.mocked(listRelationKinds).mockResolvedValue(kindList)
  vi.mocked(listSharedAliases).mockResolvedValue([])
  vi.mocked(getEntryNames).mockResolvedValue(names)
  vi.mocked(createRelation).mockResolvedValue(relations[0])
  vi.mocked(updateRelationKind).mockResolvedValue(relations[0])
  vi.mocked(deleteRelation).mockResolvedValue()
  vi.mocked(setRelationBidirectional).mockResolvedValue(relations[0])
  vi.mocked(setRelationAliasesEnabled).mockResolvedValue(relations[0])
  vi.mocked(addRelationAlias).mockResolvedValue({ id: 'ra9', relationId: 'r2', text: '新友', sort: 1, side: 'target' })
  vi.mocked(renameRelationAlias).mockResolvedValue({ id: 'ra2t', relationId: 'r2', text: '新稱', sort: 0, side: 'target' })
  vi.mocked(deleteRelationAlias).mockResolvedValue()
})

describe('RelationsTable rows', () => {
  it('shows direction, kind, target name and both alias blocks for each relation', async () => {
    const { wrapper } = await mountTable()
    expect(kindInput(wrapper, '隸屬')).toBeDefined()
    const out = rowFor(wrapper, '隸屬')!
    expect(out.find('.rt__sentence').text()).toContain('此條目')
    expect(out.text()).toContain('灰港商會')
    expect(out.text()).toContain('商會信差')
    const twoWay = rowFor(wrapper, '同伴')!
    expect(twoWay.find('.rt__sentence').text()).toContain('↔')
    expect(twoWay.text()).toContain('沈舟')
    expect(twoWay.text()).toContain('舊友')
    expect(twoWay.find('input[aria-label="重新命名 Rename 老夥伴"]').exists()).toBe(true)
  })

  it('shows 被指向 for a one-way relation pointing at this entry', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([
      endOf({ id: 'r3', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '僱用', createdAt: 1, bidirectional: false, aliasesEnabled: true }),
      endOf({ id: 'r4', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '合夥', createdAt: 2, bidirectional: true, aliasesEnabled: true }),
    ])
    const { wrapper } = await mountTable()
    const incoming = rowFor(wrapper, '僱用')!.find('.rt__sentence').text()
    expect(incoming.indexOf('沈舟')).toBeLessThan(incoming.indexOf('此條目'))
    expect(rowFor(wrapper, '合夥')!.find('.rt__sentence').text()).toContain('↔')
  })

  it('reads the sentence with this entry on the left for outgoing rows', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    expect(row.find('.rt__sentence .rt__party').text()).toContain('此條目')
    expect(row.find('.rt__sentence').text()).toContain('灰港商會')
    expect(row.find('.rt__sr').text()).toBe('指向 Points to')
    expect(row.find('.rt__sentence').text().indexOf('此條目')).toBeLessThan(row.find('.rt__sentence').text().indexOf('灰港商會'))
  })

  it('labels the two-way switch in the row', async () => {
    const { wrapper } = await mountTable()
    const sw = rowFor(wrapper, '隸屬')!.find('button[role="switch"]')
    const labelId = sw.attributes('aria-labelledby')!
    expect(wrapper.find(`#${labelId}`).text()).toContain('雙向')
  })

  it('looks up every other entry name in one call', async () => {
    await mountTable()
    expect(getEntryNames).toHaveBeenCalledTimes(1)
    expect(vi.mocked(getEntryNames).mock.calls[0][0]).toEqual(['e1', 'e2', 'e3'])
  })

  it('shows the empty state with no relations', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([])
    const { wrapper } = await mountTable()
    expect(wrapper.text()).toContain('尚無關係')
    expect(getEntryNames).toHaveBeenCalledWith(['e1'])
  })

  it('links each target to its profile route under the project prefix', async () => {
    const { wrapper } = await mountTable()
    const link = rowFor(wrapper, '隸屬')!.find('a')
    expect(link.text()).toBe('灰港商會')
    expect(link.attributes('href')).toBe('/db/t-fac/e2')
  })

  it('links targets under the group prefix in a group session', async () => {
    const { wrapper } = await mountTable({ kind: 'group' })
    expect(rowFor(wrapper, '隸屬')!.find('a').attributes('href')).toBe('/group/db/t-fac/e2')
  })

  it('wraps the table in a ViewBar with grouping and sorting', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.findComponent(ViewBar).exists()).toBe(true)
    expect(wrapper.find('[role="toolbar"]').exists()).toBe(true)
    expect(wrapper.find('[role="radiogroup"][aria-label="檢視方式 View mode"]').exists()).toBe(false)
  })

  it('groups rows by kind when asked', async () => {
    const { wrapper } = await mountTable()
    wrapper.findComponent(ViewBar).vm.$emit('update:group', 'kind')
    await flushPromises()
    const headers = wrapper.findAll('th[scope="rowgroup"]').map((th) => th.text())
    expect(headers).toEqual(['隸屬', '同伴'])
  })

  it('sorts rows by creation order when asked', async () => {
    const { wrapper } = await mountTable()
    wrapper.findComponent(ViewBar).vm.$emit('update:sort', 'created')
    await flushPromises()
    const kinds = wrapper.findAll('input[aria-label="種類 Kind"]').map((i) => (i.element as HTMLInputElement).value)
    expect(kinds).toEqual(['同伴', '隸屬'])
  })
})

describe('RelationsTable add relation', () => {
  async function pickFirst(wrapper: VueWrapper, query: string) {
    await wrapper.find('.rt__combo input').setValue(query)
    await waitForDebounce()
    await flushPromises()
  }

  it('creates an outgoing relation when the direction is 指向', async () => {
    const { wrapper } = await mountTable({ search: [{ id: 'e3', name: '沈舟', typeId: 't-char' }] })
    await wrapper.find('.rt__form-kind').setValue('同伴')
    await pickFirst(wrapper, '沈')
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(createRelation).toHaveBeenCalledWith('e1', 'e3', '同伴', false)
    expect(listRelationEnds).toHaveBeenCalledTimes(2)
  })

  it('creates a two-way relation when the direction is 雙向', async () => {
    const { wrapper } = await mountTable({ search: [{ id: 'e3', name: '沈舟', typeId: 't-char' }] })
    await wrapper.find('tfoot.rt__add button[role="switch"]').trigger('click')
    await wrapper.find('.rt__form-kind').setValue('同伴')
    await pickFirst(wrapper, '沈')
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(createRelation).toHaveBeenCalledWith('e1', 'e3', '同伴', true)
  })

  it('creates an incoming relation when the direction is 被指向', async () => {
    const { wrapper } = await mountTable({ search: [{ id: 'e3', name: '沈舟', typeId: 't-char' }] })
    await wrapper.find('button[aria-label="交換方向 Swap direction"]').trigger('click')
    await wrapper.find('.rt__form-kind').setValue('僱用')
    await pickFirst(wrapper, '沈')
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(createRelation).toHaveBeenCalledWith('e3', 'e1', '僱用', false)
  })

  it('moves through options with arrow keys and picks with Enter', async () => {
    const { wrapper } = await mountTable({ search: [
      { id: 'e2', name: '灰港商會', typeId: 't-fac' },
      { id: 'e3', name: '沈舟', typeId: 't-char' },
    ] })
    const combo = wrapper.find('.rt__combo input')
    await wrapper.find('.rt__form-kind').setValue('同伴')
    await pickFirst(wrapper, '')
    expect(combo.attributes('aria-expanded')).toBe('true')
    await combo.trigger('keydown', { key: 'ArrowDown' })
    expect(combo.attributes('aria-activedescendant')).toBeDefined()
    await combo.trigger('keydown', { key: 'Enter' })
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(createRelation).toHaveBeenCalledWith('e1', 'e3', '同伴', false)
  })

  it('closes the options with Escape', async () => {
    const { wrapper } = await mountTable({ search: [{ id: 'e3', name: '沈舟', typeId: 't-char' }] })
    const combo = wrapper.find('.rt__combo input')
    await pickFirst(wrapper, '沈')
    await combo.trigger('keydown', { key: 'Escape' })
    expect(combo.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('omits this entry from the target picker and its keyboard options', async () => {
    const { wrapper } = await mountTable({ search: [
      { id: 'e1', name: '林默', typeId: 't-char' },
      { id: 'e3', name: '沈舟', typeId: 't-char' },
    ] })
    const combo = wrapper.find('.rt__combo input')
    await wrapper.find('.rt__form-kind').setValue('自我')
    await pickFirst(wrapper, '林')
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual(['沈舟'])
    await combo.trigger('keydown', { key: 'Enter' })
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(createRelation).toHaveBeenCalledWith('e1', 'e3', '自我', false)
  })

  it('requires a kind and a target with toasts and invalid fields', async () => {
    const { wrapper } = await mountTable()
    await wrapper.find('form.rt__form').trigger('submit')
    expect(useToastStore().current?.text).toBe('請輸入關係種類 Enter a relation kind')
    expect(wrapper.find('.rt__form-kind').attributes('aria-invalid')).toBe('true')
    await wrapper.find('.rt__form-kind').setValue('同伴')
    expect(wrapper.find('.rt__form-kind').attributes('aria-invalid')).toBeUndefined()
    await wrapper.find('form.rt__form').trigger('submit')
    expect(useToastStore().current?.text).toBe('請選擇對象 Choose a target')
    expect(wrapper.find('.rt__combo input').attributes('aria-invalid')).toBe('true')
    expect(createRelation).not.toHaveBeenCalled()
  })
})

describe('RelationsTable add row sentence', () => {
  async function fillTarget(wrapper: VueWrapper) {
    await wrapper.find('.rt__form-kind').setValue('上級')
    await wrapper.find('.rt__combo input').setValue('沈')
    await waitForDebounce()
    await flushPromises()
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
  }

  const search = [{ id: 'e3', name: '沈舟', typeId: 't-char' }]

  it('previews the sentence with real names', async () => {
    const { wrapper } = await mountTable({ search })
    await fillTarget(wrapper)
    expect(wrapper.find('.rt__preview').text()).toBe('林默 —上級→ 沈舟')
  })

  it('swaps the source and the target and flips the preview and arrows', async () => {
    const { wrapper } = await mountTable({ search })
    await fillTarget(wrapper)
    await wrapper.find('button[aria-label="交換方向 Swap direction"]').trigger('click')
    expect(wrapper.find('.rt__preview').text()).toBe('沈舟 —上級→ 林默')
    const arrows = wrapper.findAll('tfoot.rt__add .rt__arrow').map((a) => a.text())
    expect(arrows).toEqual(['←', '—'])
  })

  it('disables the swap button and shows ↔ while two-way is on', async () => {
    const { wrapper } = await mountTable({ search })
    await fillTarget(wrapper)
    await wrapper.find('tfoot.rt__add button[role="switch"]').trigger('click')
    const swap = wrapper.find('button[aria-label="交換方向 Swap direction"]')
    expect(swap.attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('tfoot.rt__add .rt__arrow').map((a) => a.text())).toEqual(['↔', '↔'])
    expect(wrapper.find('.rt__preview').text()).toBe('林默 ↔上級↔ 沈舟')
  })

  it('labels the two-way switch and gives each field a screen-reader label', async () => {
    const { wrapper } = await mountTable({ search })
    const sw = wrapper.find('tfoot.rt__add button[role="switch"]')
    expect(wrapper.find(`#${sw.attributes('aria-labelledby')}`).text()).toContain('雙向')
    const kind = wrapper.find('.rt__form-kind').element
    expect(wrapper.find(`label[for="${kind.id}"]`).text()).toContain('種類')
    expect(kind.getAttribute('form')).toBe(wrapper.find('form.rt__form').attributes('id'))
  })

  it('puts the swap button left of the 此條目 chip in DOM order', async () => {
    const { wrapper } = await mountTable({ search })
    const form = wrapper.find('tfoot.rt__add').element
    const swap = form.querySelector('button.rt__swap')!
    const chip = form.querySelector('.rt__sentence .rt__party')!
    expect(swap.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const arrow = form.querySelector('.rt__arrow')!
    expect(chip.compareDocumentPosition(arrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('tabs through the add row in visual order: swap, kind, target, two-way, submit', async () => {
    const { wrapper } = await mountTable({ search })
    const form = wrapper.find('tfoot.rt__add').element
    const focusable = Array.from(form.querySelectorAll<HTMLElement>('button:not([disabled]), input'))
    const expected = [
      form.querySelector('button.rt__swap'),
      form.querySelector('.rt__form-kind'),
      form.querySelector('.rt__combo input'),
      form.querySelector('button[role="switch"]'),
      form.querySelector('button[type="submit"]'),
    ]
    expect(focusable).toHaveLength(expected.length)
    expected.forEach((el, i) => expect(focusable[i]).toBe(el))
  })
})

describe('RelationsTable kind suggestions', () => {
  const search = [{ id: 'e3', name: '沈舟', typeId: 't-char' }]

  it('suggests project and group kinds that contain the typed text in the add row', async () => {
    const { wrapper } = await mountTable({ search })
    const kind = wrapper.find('.rt__form-kind')
    await kind.setValue('級')
    expect(kind.attributes('aria-expanded')).toBe('true')
    expect(wrapper.findAll('tfoot.rt__add [role="option"]').map((o) => o.text())).toEqual(['上級'])
  })

  it('does not repeat the exact typed kind', async () => {
    const { wrapper } = await mountTable({ search })
    await wrapper.find('.rt__form-kind').setValue('同伴')
    expect(wrapper.find('.rt__form-kind').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('tfoot.rt__add [role="listbox"]').exists()).toBe(false)
  })

  it('moves with arrow keys, picks with Enter and keeps the form from submitting', async () => {
    const { wrapper } = await mountTable({ search })
    const kind = wrapper.find('.rt__form-kind')
    await kind.setValue('僱')
    await kind.trigger('keydown', { key: 'ArrowDown' })
    expect(kind.attributes('aria-activedescendant')).toBeDefined()
    await kind.trigger('keydown', { key: 'Enter' })
    expect((kind.element as HTMLInputElement).value).toBe('僱用')
    expect(wrapper.find('tfoot.rt__add [role="listbox"]').exists()).toBe(false)
    expect(createRelation).not.toHaveBeenCalled()
  })

  it('closes the suggestions with Escape without clearing the text', async () => {
    const { wrapper } = await mountTable({ search })
    const kind = wrapper.find('.rt__form-kind')
    await kind.setValue('級')
    await kind.trigger('keydown', { key: 'Escape' })
    expect(kind.attributes('aria-expanded')).toBe('false')
    expect((kind.element as HTMLInputElement).value).toBe('級')
  })

  it('picks a suggestion with a mouse press', async () => {
    const { wrapper } = await mountTable({ search })
    await wrapper.find('.rt__form-kind').setValue('僱')
    await wrapper.find('tfoot.rt__add [role="option"]').trigger('mousedown')
    expect((wrapper.find('.rt__form-kind').element as HTMLInputElement).value).toBe('僱用')
  })

  it('suggests kinds in the rename input and commits the picked one', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, "隸屬")!
    const input = row.find('input[aria-label="種類 Kind"]')
    ;(input.element as HTMLInputElement).value = '同'
    await input.trigger('input')
    expect(wrapper.find('[role="listbox"] [role="option"]').text()).toBe('同伴')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(updateRelationKind).toHaveBeenCalledWith('r1', '同伴')
  })

  it('reloads the kinds after a relation is added', async () => {
    const { wrapper } = await mountTable({ search })
    expect(listRelationKinds).toHaveBeenCalledTimes(1)
    await wrapper.find('.rt__form-kind').setValue('上級')
    await wrapper.find('.rt__combo input').setValue('沈')
    await waitForDebounce()
    await flushPromises()
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(listRelationKinds).toHaveBeenCalledTimes(2)
  })
})

describe('RelationsTable two-way', () => {
  function switchIn(row: ReturnType<typeof rowFor>) {
    return row!.find('button[role="switch"]')
  }

  function aliasSwitchIn(row: ReturnType<typeof rowFor>) {
    return row!.find('[data-testid="aliases-switch"]')
  }

  function aliasForm(row: ReturnType<typeof rowFor>) {
    return row!.find('form.rt__alias-form')
  }

  it('shows the two-way switch state for each row', async () => {
    const { wrapper } = await mountTable()
    expect(switchIn(rowFor(wrapper, '隸屬')).attributes('aria-checked')).toBe('false')
    expect(switchIn(rowFor(wrapper, '同伴')).attributes('aria-checked')).toBe('true')
  })

  it('turns a relation\'s aliases off and reloads', async () => {
    const { wrapper } = await mountTable()
    await aliasSwitchIn(rowFor(wrapper, '同伴')).trigger('click')
    await flushPromises()
    expect(setRelationAliasesEnabled).toHaveBeenCalledWith('e1', 'r2', false)
    expect(listRelationEnds).toHaveBeenCalledTimes(2)
  })

  it('dims an alias-off block with a note and keeps its names readable', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([
      endOf({ ...relations[0], aliasesEnabled: false }),
      endOf(relations[1]),
    ])
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    expect(aliasCellOf(row).find(`[aria-label="${NO_ALIASES}"]`).exists()).toBe(true)
    expect(row.find('.rt__names--off').exists()).toBe(true)
    expect(row.text()).toContain('別名已停用 Aliases are off')
    expect(row.text()).toContain('商會信差')
    expect(rowFor(wrapper, '同伴')!.find('.rt__names--off').exists()).toBe(false)
  })

  it('shows no alias switch on a locked group relation, only its state', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf({ ...relations[0], origin: 'group', aliasesEnabled: false })])
    const { wrapper } = await mountTable()
    const row = wrapper.findAll('tbody tr').find((tr) => tr.text().includes('隸屬'))!
    expect(aliasSwitchIn(row).exists()).toBe(false)
    expect(row.text()).toContain('別名已停用 Aliases are off')
  })

  it('turns a relation two-way and reloads', async () => {
    const { wrapper } = await mountTable()
    await switchIn(rowFor(wrapper, '隸屬')).trigger('click')
    await flushPromises()
    expect(setRelationBidirectional).toHaveBeenCalledWith('r1', true)
    expect(listRelationEnds).toHaveBeenCalledTimes(2)
  })

  it('keeps the server state when the switch update fails', async () => {
    vi.mocked(setRelationBidirectional).mockRejectedValue({ code: 'invalid', message: '不能改為雙向' })
    const { wrapper, pushError } = await mountTable()
    await switchIn(rowFor(wrapper, '隸屬')).trigger('click')
    await flushPromises()
    expect(switchIn(rowFor(wrapper, '隸屬')).attributes('aria-checked')).toBe('false')
    expect(listRelationEnds).toHaveBeenCalledTimes(1)
    expect(pushError).toHaveBeenCalledWith({ code: 'invalid', message: '不能改為雙向' })
  })

  it('shows only the other side, with its page link, on a one-way relation from this entry', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    expect(aliasForm(row).exists()).toBe(false)
    expect(row.find('input[aria-label^="重新命名"]').exists()).toBe(false)
    expect(row.find('.rt__side--own').exists()).toBe(false)
    expect(row.find('.rt__side--other a.rt__hint').exists()).toBe(true)
    expect(row.text()).toContain('商會信差')
  })

  it('edits the own block on a one-way relation pointing here and hides legacy source rows', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([
      endOf({ id: 'r3', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '僱用', createdAt: 1, bidirectional: false, aliasesEnabled: true }),
    ])
    vi.mocked(listRelationAliases).mockResolvedValue([
      { id: 'ra3', relationId: 'r3', text: '前雇主', sort: 0, side: 'target' },
      { id: 'ra3s', relationId: 'r3', text: '舊稱', sort: 0, side: 'source' },
    ])
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '僱用')!
    expect(row.find('input[aria-label="重新命名 Rename 前雇主"]').exists()).toBe(true)
    expect(row.text()).not.toContain('舊稱')
    expect(aliasForm(row).exists()).toBe(true)
    expect(row.find('button[aria-label="移除關係別名 Remove 前雇主"]').exists()).toBe(true)
  })

  it('shows the link to the other page only where the other end holds a side here', async () => {
    const { wrapper } = await mountTable()
    expect(rowFor(wrapper, '隸屬')!.find('a.rt__hint').exists()).toBe(true)
    expect(rowFor(wrapper, '同伴')!.find('a.rt__hint').exists()).toBe(true)
  })

  it('hides the link on a one-way relation pointing here', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([
      endOf({ id: 'r3', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '僱用', createdAt: 1, bidirectional: false, aliasesEnabled: true }),
    ])
    const { wrapper } = await mountTable()
    expect(rowFor(wrapper, '僱用')!.find('a.rt__hint').exists()).toBe(false)
    expect(rowFor(wrapper, '僱用')!.find('.rt__side--other').exists()).toBe(false)
  })

  it('shows the other block read-only with a link to the other entry page', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    const otherPills = row.findAll('ul.rt__names')[1]
    expect(otherPills.text()).toContain('舊友')
    expect(otherPills.find('input').exists()).toBe(false)
    expect(otherPills.find('.rt__name-remove').exists()).toBe(false)
    expect(row.find('a.rt__hint').attributes('href')).toBe('/db/t-char/e3/relations')
  })

  it('adds to the own side of a two-way relation', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    await aliasForm(row).find('input').setValue('新友')
    await aliasForm(row).trigger('submit')
    await flushPromises()
    expect(addRelationAlias).toHaveBeenLastCalledWith('r2', '新友', 'target')
    expect(listRelationEnds).toHaveBeenCalledTimes(2)
  })
})

describe('RelationsTable edits', () => {
  it('updates the kind when the inline input commits a new value', async () => {
    const { wrapper } = await mountTable()
    const input = kindInput(wrapper, '隸屬')!
    const el = input.element as HTMLInputElement
    el.value = '從屬'
    await input.trigger('change')
    expect(updateRelationKind).toHaveBeenCalledWith('r1', '從屬')
  })

  it('rejects an empty kind with a toast and marks the field invalid', async () => {
    const { wrapper } = await mountTable()
    const input = kindInput(wrapper, '隸屬')!
    const el = input.element as HTMLInputElement
    el.value = '   '
    await input.trigger('change')
    expect(updateRelationKind).not.toHaveBeenCalled()
    expect(useToastStore().current?.text).toBe('種類不可為空 Kind is required')
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('reverts the kind on Escape', async () => {
    const { wrapper } = await mountTable()
    const input = kindInput(wrapper, '隸屬')!
    const el = input.element as HTMLInputElement
    el.value = '改'
    await input.trigger('keydown', { key: 'Escape' })
    expect((input.element as HTMLInputElement).value).toBe('隸屬')
  })

  it('rejects a duplicate alias in the own block', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    await row.find('form.rt__alias-form input').setValue('老夥伴')
    await row.find('form.rt__alias-form').trigger('submit')
    expect(addRelationAlias).not.toHaveBeenCalled()
    expect(useToastStore().current?.text).toBe('別名重複 Duplicate alias')
    expect(row.find('form.rt__alias-form input').attributes('aria-invalid')).toBe('true')
  })

  it('renames an own alias on change', async () => {
    const { wrapper } = await mountTable()
    const input = rowFor(wrapper, '同伴')!.find('input[aria-label="重新命名 Rename 老夥伴"]')
    ;(input.element as HTMLInputElement).value = '新稱'
    await input.trigger('change')
    await flushPromises()
    expect(renameRelationAlias).toHaveBeenCalledWith('ra2t', '新稱')
    expect(listRelationEnds).toHaveBeenCalledTimes(2)
  })

  it('reverts an empty rename with a toast', async () => {
    const { wrapper } = await mountTable()
    const input = rowFor(wrapper, '同伴')!.find('input[aria-label="重新命名 Rename 老夥伴"]')
    ;(input.element as HTMLInputElement).value = '  '
    await input.trigger('change')
    expect(renameRelationAlias).not.toHaveBeenCalled()
    expect((input.element as HTMLInputElement).value).toBe('老夥伴')
    expect(useToastStore().current?.text).toBe('別名不可為空 Alias is required')
  })

  it('removes an own alias by its pill button', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    await row.find('button[aria-label="移除關係別名 Remove 老夥伴"]').trigger('click')
    await flushPromises()
    expect(deleteRelationAlias).toHaveBeenCalledWith('ra2t')
  })

  it('removes a relation only after the second confirmation', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    await row.findAll('button').find((b) => b.text() === '移除 Remove')!.trigger('click')
    expect(row.text()).toContain('確定移除？')
    expect(deleteRelation).not.toHaveBeenCalled()

    await row.findAll('button').find((b) => b.text() === '取消 Cancel')!.trigger('click')
    expect(rowFor(wrapper, '隸屬')!.text()).not.toContain('確定移除？')

    await rowFor(wrapper, '隸屬')!.findAll('button').find((b) => b.text() === '移除 Remove')!.trigger('click')
    await rowFor(wrapper, '隸屬')!.findAll('button').find((b) => b.text() === '確定 Confirm')!.trigger('click')
    await flushPromises()
    expect(deleteRelation).toHaveBeenCalledWith('r1')
  })
})

describe('RelationsTable errors', () => {
  it('shows an invalid-code message from the API as a toast', async () => {
    vi.mocked(deleteRelation).mockRejectedValue({ code: 'invalid', message: '關係不合法' })
    const { wrapper, pushError } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    await row.findAll('button').find((b) => b.text() === '移除 Remove')!.trigger('click')
    await rowFor(wrapper, '隸屬')!.findAll('button').find((b) => b.text() === '確定 Confirm')!.trigger('click')
    await flushPromises()
    expect(pushError).toHaveBeenCalledWith({ code: 'invalid', message: '關係不合法' })
    expect(useToastStore().current).toMatchObject({ text: '關係不合法', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('explains that a notFound relation belongs to the group', async () => {
    vi.mocked(deleteRelation).mockRejectedValue({ code: 'notFound', message: 'x' })
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    await row.findAll('button').find((b) => b.text() === '移除 Remove')!.trigger('click')
    await rowFor(wrapper, '隸屬')!.findAll('button').find((b) => b.text() === '確定 Confirm')!.trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe(
      '這是群組的關係，請在群組中修改 This relation belongs to the group',
    )
  })

  it('shows a generic message for other errors', async () => {
    vi.mocked(createRelation).mockRejectedValue(new Error('locked'))
    const { wrapper, pushError } = await mountTable({ search: [{ id: 'e3', name: '沈舟', typeId: 't-char' }] })
    await wrapper.find('.rt__form-kind').setValue('同伴')
    await wrapper.find('.rt__combo input').setValue('沈')
    await waitForDebounce()
    await flushPromises()
    await wrapper.findAll('[role="option"]')[0].trigger('mousedown')
    await wrapper.find('form.rt__form').trigger('submit')
    await flushPromises()
    expect(pushError).toHaveBeenCalledWith(expect.any(Error))
    expect(useToastStore().current?.text).toBe('操作失敗，請再試一次。 Action failed. Try again.')
  })
})

describe('RelationsTable group relations', () => {
  const groupOneWay: Relation = { id: 'g1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '盟約', createdAt: 3, bidirectional: false, aliasesEnabled: true, origin: 'group' }
  const groupTwoWay: Relation = { id: 'g2', sourceEntryId: 'e3', targetEntryId: 'e1', kind: '舊識', createdAt: 4, bidirectional: true, aliasesEnabled: true, origin: 'group' }

  function groupRowFor(wrapper: VueWrapper, kind: string) {
    return wrapper.findAll('tbody tr').find((tr) => tr.text().includes(kind) && tr.text().includes('群組 Group'))
  }

  beforeEach(() => {
    vi.mocked(listRelationAliases).mockImplementation((id) =>
      Promise.resolve(
        id === 'g1' ? [{ id: 'ga1', relationId: 'g1', text: '盟友', sort: 0, side: 'target' }] : relationAliases(id),
      ),
    )
  })

  it('shows the group marker and read-only kind without edit controls', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupOneWay)])
    const { wrapper } = await mountTable()
    const row = groupRowFor(wrapper, '盟約')!
    expect(row.find('.rt__origin').text()).toBe('群組 Group')
    expect(row.find('.rt__origin').attributes('title')).toBe('這是群組的關係，請在群組中修改 This relation belongs to the group')
    expect(row.find('.rt__sentence').text()).toContain('盟約')
    expect(row.find('input').exists()).toBe(false)
    expect(row.find('button[role="switch"]').exists()).toBe(false)
    expect(row.find('.rt__sentence').text()).toContain('→')
    expect(row.find('form.rt__alias-form').exists()).toBe(false)
    expect(row.find('button[aria-label^="移除關係別名"]').exists()).toBe(false)
    expect(row.findAll('button').find((b) => b.text() === '移除 Remove')).toBeUndefined()
  })

  it('shows the two-way state as text for a group relation', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupTwoWay)])
    const { wrapper } = await mountTable()
    const row = groupRowFor(wrapper, '舊識')!
    expect(row.text()).toContain('雙向')
    expect(row.find('.rt__sentence').text()).toContain('↔')
    expect(row.find('button[role="switch"]').exists()).toBe(false)
    expect(row.find('input').exists()).toBe(false)
  })

  it('keeps group aliases read-only in both blocks', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupOneWay)])
    const { wrapper } = await mountTable()
    const row = groupRowFor(wrapper, '盟約')!
    expect(row.find('.rt__side--other').find('ul.rt__names').text()).toContain('盟友')
    expect(row.find('a.rt__hint').exists()).toBe(false)
    expect(row.findAll('button').every((b) => (b.attributes('aria-label') ?? '').startsWith('複製引用'))).toBe(true)
    expect(row.find('.rt__name-remove').exists()).toBe(false)
    expect(row.find('input[aria-label^="重新命名"]').exists()).toBe(false)
  })

  it('keeps every edit control on own rows in a mixed table', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(relations[0]), endOf(groupOneWay), endOf({ ...relations[1], origin: 'own' })])
    const { wrapper } = await mountTable()
    const own = rowFor(wrapper, '隸屬')!
    expect(own.find('button[role="switch"]').exists()).toBe(true)
    expect(own.find('input[aria-label="種類 Kind"]').exists()).toBe(true)
    expect(own.findAll('button').find((b) => b.text() === '移除 Remove')).toBeDefined()
    const twoWay = rowFor(wrapper, '同伴')!
    expect(twoWay.find('button[role="switch"]').exists()).toBe(true)
    expect(twoWay.find('form.rt__alias-form').exists()).toBe(true)
    expect(twoWay.find('.rt__origin').exists()).toBe(false)
    expect(groupRowFor(wrapper, '盟約')!.find('button[role="switch"]').exists()).toBe(false)
    expect(wrapper.findAll('.rt__origin')).toHaveLength(1)
  })

  it('treats a relation without origin as own', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf({ ...relations[0], origin: undefined })])
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    expect(row.find('.rt__origin').exists()).toBe(false)
    expect(row.find('button[role="switch"]').exists()).toBe(true)
    expect(row.find('input[aria-label="種類 Kind"]').exists()).toBe(true)
  })
})

describe('RelationsTable copy mention', () => {
  it('names the entry at the side as holder: own values on this entry, other values on the other', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.find('button[aria-label="複製引用 Copy {{e3:同伴:mo:1}}"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="複製引用 Copy {{mo:同伴:e3:1}}"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="複製引用 Copy {{mo:隸屬:e2:1}}"]').exists()).toBe(true)
  })

  it('uses the index among the side values', async () => {
    const { wrapper } = await mountTable()
    await rowFor(wrapper, '隸屬')!.find('.rt__side--other').find('button.rt__more').trigger('click')
    expect(wrapper.find('button[aria-label="複製引用 Copy {{mo:隸屬:e2:1}}"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="複製引用 Copy {{mo:隸屬:e2:2}}"]').exists()).toBe(true)
  })

  it('gives two different copy texts when both sides hold the same text', async () => {
    vi.mocked(listRelationAliases).mockImplementation((id) =>
      Promise.resolve(
        id === 'r2'
          ? [
              { id: 'same-s', relationId: 'r2', text: '同名', sort: 0, side: 'source' },
              { id: 'same-t', relationId: 'r2', text: '同名', sort: 0, side: 'target' },
            ]
          : relationAliases(id),
      ),
    )
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    const copies = row.findAll('button').map((b) => b.attributes('aria-label') ?? '').filter((l) => l.startsWith('複製引用'))
    expect(copies).toEqual(['複製引用 Copy {{e3:同伴:mo:1}}', '複製引用 Copy {{mo:同伴:e3:1}}'])
  })

  it('writes the mention to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { wrapper } = await mountTable()
    await rowFor(wrapper, '隸屬')!.find('.rt__side--other').find('button.rt__more').trigger('click')
    await wrapper.find('button[aria-label="複製引用 Copy {{mo:隸屬:e2:2}}"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('{{mo:隸屬:e2:2}}')
  })

  it('reports a clipboard failure through the toast', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { wrapper, pushError } = await mountTable()
    await wrapper.find('button[aria-label="複製引用 Copy {{mo:隸屬:e2:1}}"]').trigger('click')
    await flushPromises()
    expect(pushError).toHaveBeenCalled()
  })

  it('shows no derived section any more', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.text()).not.toContain('派生別名')
  })
})

describe('RelationsTable two-way column', () => {
  it('puts the two-way switch in its own column, not in the sentence', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.findAll('thead th')[1].text()).toBe('雙向 Two-way')
    const row = rowFor(wrapper, '隸屬')!
    expect(row.find('.rt__sentence').find('button[role="switch"]').exists()).toBe(false)
    expect(row.find('td.rt__two-way button[role="switch"]').exists()).toBe(true)
  })

  it('toggles the switch from the two-way column', async () => {
    const { wrapper } = await mountTable()
    await rowFor(wrapper, '隸屬')!.find('td.rt__two-way button[role="switch"]').trigger('click')
    await flushPromises()
    expect(setRelationBidirectional).toHaveBeenCalledWith('r1', true)
  })
})

function mockAliases(extra: Record<string, RelationAlias[]>) {
  vi.mocked(listRelationAliases).mockImplementation((id) => Promise.resolve(extra[id] ?? relationAliases(id)))
}

function namesOf(side: 'source' | 'target', relationId: string, count: number): RelationAlias[] {
  return Array.from({ length: count }, (_, i) => ({ id: `${relationId}-${side}-${i}`, relationId, text: `${side}${i + 1}`, sort: i, side }))
}

describe('RelationsTable two-way column', () => {
  it('puts the two-way switch in its own column, not in the sentence', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.findAll('thead th')[1].text()).toBe('雙向 Two-way')
    const row = rowFor(wrapper, '隸屬')!
    expect(row.find('.rt__sentence').find('button[role="switch"]').exists()).toBe(false)
    expect(row.find('td.rt__two-way button[role="switch"]').exists()).toBe(true)
  })

  it('toggles the switch from the two-way column', async () => {
    const { wrapper } = await mountTable()
    await rowFor(wrapper, '隸屬')!.find('td.rt__two-way button[role="switch"]').trigger('click')
    await flushPromises()
    expect(setRelationBidirectional).toHaveBeenCalledWith('r1', true)
  })
})

describe('RelationsTable name lists', () => {
  it('shows the first own name with a show-all toggle that reports the total', async () => {
    mockAliases({ r2: namesOf('target', 'r2', 5) })
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    const toggle = row.find('button.rt__more')
    expect(row.findAll('ul.rt__names')[0].findAll('li.rt__name')).toHaveLength(1)
    expect(toggle.text()).toBe('展開 Show all 5')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-controls')).toBe(row.findAll('ul.rt__names')[0].attributes('id'))
    await toggle.trigger('click')
    expect(rowFor(wrapper, '同伴')!.findAll('ul.rt__names')[0].findAll('li.rt__name')).toHaveLength(5)
    expect(toggle.text()).toBe('收合 Collapse')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    await toggle.trigger('click')
    expect(rowFor(wrapper, '同伴')!.findAll('ul.rt__names')[0].findAll('li.rt__name')).toHaveLength(1)
    expect(toggle.attributes('aria-expanded')).toBe('false')
  })

  it('collapses the other-side list the same way and keeps its page link under it', async () => {
    mockAliases({ r1: namesOf('target', 'r1', 4) })
    const { wrapper } = await mountTable()
    const cell = () => rowFor(wrapper, '隸屬')!.find('.rt__side--other')
    expect(cell().findAll('li')).toHaveLength(1)
    expect(cell().find('button.rt__more').text()).toBe('展開 Show all 4')
    expect(cell().find('a.rt__hint').exists()).toBe(true)
    await cell().find('button.rt__more').trigger('click')
    expect(cell().findAll('li')).toHaveLength(4)
    expect(cell().find('button.rt__more').attributes('aria-expanded')).toBe('true')
    expect(cell().find('a.rt__hint').exists()).toBe(true)
  })

  it.each([
    [0, false],
    [1, false],
    [2, true],
    [5, true],
  ])('with %i names shows the toggle: %s', async (count, hasToggle) => {
    mockAliases({ r2: namesOf('target', 'r2', count) })
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    expect(row.find('button.rt__more').exists()).toBe(hasToggle)
    expect(row.find('td.rt__names-cell').findAll('li.rt__name')).toHaveLength(hasToggle ? 1 : count)
  })

  it('keeps the toggle state per row and per side', async () => {
    mockAliases({ r1: namesOf('target', 'r1', 2), r2: namesOf('target', 'r2', 2) })
    const { wrapper } = await mountTable()
    const ownToggle = () => rowFor(wrapper, '同伴')!.find('.rt__side--own').find('button.rt__more')
    const otherToggle = () => rowFor(wrapper, '隸屬')!.find('.rt__side--other').find('button.rt__more')
    await ownToggle().trigger('click')
    expect(ownToggle().attributes('aria-expanded')).toBe('true')
    expect(otherToggle().attributes('aria-expanded')).toBe('false')
  })
})

describe('RelationsTable group names hint', () => {
  const groupOneWay: Relation = { id: 'g1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '盟約', createdAt: 3, bidirectional: false, aliasesEnabled: true, origin: 'group' }
  const hint = '別名請在群組頁面或繼承後設定 Set aliases in the group page or after inheriting'

  it('leaves the names cell of a group relation without names empty', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupOneWay)])
    vi.mocked(listRelationAliases).mockResolvedValue([])
    const { wrapper } = await mountTable()
    const row = wrapper.findAll('tbody tr').find((tr) => tr.text().includes('群組 Group'))!
    expect(row.find('td.rt__names-cell').text()).toBe('')
    expect(row.find('td.rt__names-cell').element.childElementCount).toBe(0)
  })

  it('does not show the hint in a group alias cell that holds names', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupOneWay)])
    vi.mocked(listRelationAliases).mockResolvedValue([{ id: 'ga1', relationId: 'g1', text: '盟友', sort: 0, side: 'target' }])
    const { wrapper } = await mountTable()
    const row = wrapper.findAll('tbody tr').find((tr) => tr.text().includes('群組 Group'))!
    const otherCell = row.find('.rt__side--other')
    expect(otherCell.text()).toContain('盟友')
    expect(otherCell.text()).not.toContain(hint)
  })

  it('never shows the hint on an editable own row, even when it is empty', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(relations[1])])
    vi.mocked(listRelationAliases).mockResolvedValue([])
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    expect(row.text()).not.toContain(hint)
    expect(row.find('form.rt__alias-form').exists()).toBe(true)
  })
})

describe('RelationsTable layout', () => {
  function ruleOf(selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(tableSource + aliasListSource)?.[1] ?? ''
  }

  it('spans the section, the table and the add row across the tab width', () => {
    expect(ruleOf('.rt')).toMatch(/width:\s*100%/)
    expect(ruleOf('.rt__table')).toMatch(/width:\s*100%/)
  })

  it('keeps the names header on one line and the actions column compact', () => {
    expect(ruleOf('.rt__table th.rt__names-col')).toMatch(/white-space:\s*nowrap/)
    expect(ruleOf('.rt__table th.rt__names-col')).toMatch(/min-width:\s*12em/)
    expect(ruleOf('.rt__actions-cell')).toMatch(/width:\s*1%/)
  })

  it('stacks the names in a boxed column with a fixed maximum width', () => {
    expect(ruleOf('.rt__names')).toMatch(/flex-direction:\s*column/)
    expect(ruleOf('.rt__names')).toMatch(/width:\s*240px/)
  })

  it('keeps every header on one line', () => {
    expect(ruleOf('.rt__table th')).toMatch(/white-space:\s*nowrap/)
  })

  it('gives the two-way column a minimum width and keeps it on one line', async () => {
    expect(ruleOf('.rt__two-way')).toMatch(/min-width:\s*4em/)
    expect(ruleOf('.rt__two-way')).toMatch(/white-space:\s*nowrap/)
    const { wrapper } = await mountTable()
    expect(wrapper.find('thead th.rt__two-way').text()).toBe('雙向 Two-way')
    expect(wrapper.find('tbody td.rt__two-way').exists()).toBe(true)
  })

  it('keeps sentence parts and alias chips from wrapping inside themselves', () => {
    expect(ruleOf('.rt__party')).toMatch(/white-space:\s*nowrap/)
    expect(ruleOf('.rt__arrow')).toMatch(/white-space:\s*nowrap/)
    expect(ruleOf('.rt__name')).toMatch(/white-space:\s*nowrap/)
  })

  it('scrolls the table inside its own container instead of squeezing columns', async () => {
    expect(ruleOf('.rt__scroll')).toMatch(/overflow-x:\s*auto/)
    const { wrapper } = await mountTable()
    expect(wrapper.find('.rt__scroll > table.rt__table').exists()).toBe(true)
  })

  it('centres cells vertically so the sentence and switches sit mid-row beside a tall name list', () => {
    expect(ruleOf('.rt__table td')).toMatch(/vertical-align:\s*middle/)
  })
})

describe('RelationsTable counterpart pairs', () => {
  function rowTexts(wrapper: VueWrapper): string[] {
    return wrapper.findAll('tbody tr').filter((tr) => tr.find('.rt__sentence').exists()).map((tr) => tr.text())
  }

  it('shows one row per relation when two relations join the same pair', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    const pairRows = rowTexts(wrapper).filter((text) => text.includes('灰港商會'))
    expect(pairRows).toHaveLength(2)
    expect(rowFor(wrapper, '隸屬')!.text()).toContain('灰港商會')
    expect(rowFor(wrapper, '長官')!.text()).toContain('灰港商會')
  })

  it('keeps rows of one counterpart adjacent in the default sort', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    const isPair = rowTexts(wrapper).map((text) => text.includes('灰港商會'))
    const first = isPair.indexOf(true)
    expect(isPair.slice(first, first + 2)).toEqual([true, true])
  })

  it('shows the ×2 badge only on rows whose counterpart has two or more relations', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    const badges = wrapper.findAll('.rt__dup').map((b) => b.text())
    expect(badges).toEqual(['×2', '×2'])
    expect(rowFor(wrapper, '同伴')!.find('.rt__dup').exists()).toBe(false)
  })

  it('shows no badge when every counterpart has one relation', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.find('.rt__dup').exists()).toBe(false)
  })

  it('groups by target from the start, with a header that names the counterpart and counts its rows', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    const headers = wrapper.findAll('th[scope="rowgroup"]')
    expect(headers).toHaveLength(2)
    const pairHeader = headers.find((th) => th.text().includes('灰港商會'))!
    expect(pairHeader.find('.rt__count').text().trim()).toBe('2')
    const soloHeader = headers.find((th) => th.text().includes('沈舟'))!
    expect(soloHeader.find('.rt__count').text().trim()).toBe('1')
  })

  it('sets the shared alias once per entry this one points to, over all relations with it', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    vi.mocked(listSharedAliases).mockResolvedValue([{ otherEntryId: 'e2', text: '商會', origin: 'own' }])
    vi.mocked(setSharedAlias).mockResolvedValue('老東家')
    const { wrapper } = await mountTable()
    const inputs = wrapper.findAll<HTMLInputElement>('.rt__shared-input')
    expect(inputs).toHaveLength(2)
    expect(inputs[0]!.element.value).toBe('商會')
    expect(inputs[0]!.attributes('placeholder')).toBe('灰港商會')
    await inputs[0]!.setValue('老東家')
    await flushPromises()
    expect(setSharedAlias).toHaveBeenCalledWith('e1', 'e2', '老東家')
    expect(inputs[0]!.element.value).toBe('老東家')
  })

  it('gives no shared alias to an entry that only points here', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(pairRelations[2]!)])
    const { wrapper } = await mountTable()
    expect(wrapper.find('.rt__shared-input').exists()).toBe(false)
  })

  it('puts each counterpart group in its own body with only its rows', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    wrapper.findComponent(ViewBar).vm.$emit('update:group', 'target')
    await flushPromises()
    const pairBody = wrapper.findAll('tbody').find((tb) => tb.find('th[scope="rowgroup"]').text().includes('灰港商會'))!
    expect(pairBody.findAll('tr')).toHaveLength(3)
    expect(pairBody.findAll('.rt__sentence')).toHaveLength(2)
  })

  it('keeps the nicknames of each relation on its own row', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue(pairRelations.map(endOf))
    const { wrapper } = await mountTable()
    const outRow = rowFor(wrapper, '隸屬')!
    const inRow = rowFor(wrapper, '長官')!
    expect(outRow.text()).toContain('商會信差')
    expect(outRow.text()).not.toContain('上司')
    expect(inRow.find('input[aria-label="重新命名 Rename 上司"]').exists()).toBe(true)
    expect(inRow.find('input[aria-label="重新命名 Rename 商會信差"]').exists()).toBe(false)
  })
})

describe('RelationsTable add row fit', () => {
  it('lets the add-relation fields shrink and wrap inside the panel at narrow widths', () => {
    expect(readRule('.rt__sentence')).toMatch(/flex-wrap:\s*wrap/)
    expect(readRule('.rt__combo')).toMatch(/width:\s*200px/)
  })
})

describe('RelationsTable inheritance', () => {
  const groupRel: Relation = { id: 'g1', sourceEntryId: 'e1', targetEntryId: 'e2', kind: '盟約', createdAt: 3, bidirectional: false, aliasesEnabled: true, origin: 'group' }
  const inheritLabel = '繼承此條目的關係與別名 Inherit relations and aliases'
  const hint = '別名請在群組頁面或繼承後設定 Set aliases in the group page or after inheriting'

  function rowWithText(wrapper: VueWrapper, text: string) {
    return wrapper.findAll('tbody tr').find((tr) => tr.text().includes(text))!
  }

  beforeEach(() => {
    resetSaveStamp()
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(false)
    vi.mocked(inheritEntryRelations).mockResolvedValue(true)
    vi.mocked(restoreEntryRelations).mockResolvedValue(true)
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(groupRel)])
    vi.mocked(listRelationAliases).mockResolvedValue([])
  })

  it('dims and disables the table of a group entry until it inherits', async () => {
    const { wrapper } = await mountTable({ inheritable: true })
    const box = wrapper.find('.rt__scroll')
    expect(box.classes()).toContain('nl-locked')
    expect(box.attributes('aria-disabled')).toBe('true')
    expect(box.attributes('inert')).toBeDefined()
  })

  it('leaves a project-owned entry undimmed and without the inherit controls', async () => {
    const { wrapper } = await mountTable()
    const box = wrapper.find('.rt__scroll')
    expect(box.classes()).not.toContain('nl-locked')
    expect(box.attributes('aria-disabled')).toBeUndefined()
    expect(box.attributes('inert')).toBeUndefined()
    expect(wrapper.find('.rt__inherit').exists()).toBe(false)
    expect(wrapper.find('.rt__restore').exists()).toBe(false)
  })

  it('puts the inherit button and the name hint in the heading, not in the rows', async () => {
    const { wrapper } = await mountTable({ inheritable: true })
    expect(wrapper.find('.rt__head .rt__inherit').text()).toBe(inheritLabel)
    expect(wrapper.find('.rt__head').text()).toContain(hint)
    expect(wrapper.find('tbody').text()).not.toContain(hint)
  })

  it('inherits on click, reloads the rows and records the save', async () => {
    const { wrapper } = await mountTable({ inheritable: true })
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    await wrapper.find('.rt__inherit').trigger('click')
    await flushPromises()
    expect(inheritEntryRelations).toHaveBeenCalledWith('e1')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(lastSavedAt.value).not.toBeNull()
    expect(wrapper.find('.rt__scroll').attributes('aria-disabled')).toBeUndefined()
    expect(wrapper.find('.rt__inherited').text()).toBe('已繼承 Inherited')
    expect(wrapper.find('.rt__inherit').exists()).toBe(false)
    expect(wrapper.find('.rt__restore').exists()).toBe(true)
    expect(wrapper.find('.rt__head').text()).not.toContain(hint)
  })

  it('asks before restoring and changes nothing when the user declines', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    const { wrapper, confirm } = await mountTable({ inheritable: true })
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(ask).toHaveBeenCalledOnce()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(restoreEntryRelations).not.toHaveBeenCalled()
    expect(wrapper.find('.rt__restore').exists()).toBe(true)
  })

  it('restores after confirmation, reloads and dims the table again', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValueOnce(true).mockResolvedValue(false)
    const { wrapper, confirm } = await mountTable({ inheritable: true })
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(restoreEntryRelations).toHaveBeenCalledWith('e1')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.find('.rt__scroll').attributes('aria-disabled')).toBe('true')
    expect(wrapper.find('.rt__inherit').exists()).toBe(true)
    expect(wrapper.find('.rt__restore').exists()).toBe(false)
  })

  it('shows one status message and stays dimmed when inheriting fails', async () => {
    vi.mocked(inheritEntryRelations).mockRejectedValue(new Error('disk full'))
    const { wrapper, pushError } = await mountTable({ inheritable: true })
    await wrapper.find('.rt__inherit').trigger('click')
    await flushPromises()
    expect(pushError).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.rt__scroll').attributes('aria-disabled')).toBe('true')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('makes a group relation editable when the backend marks its end editable', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: groupRel, ownSide: 'source', otherSide: 'target', editable: true }])
    const { wrapper } = await mountTable({ inheritable: true })
    const row = rowFor(wrapper, '盟約')!
    expect(row.find('input[aria-label="種類 Kind"]').exists()).toBe(true)
    expect(row.find('button[role="switch"]').exists()).toBe(true)
    expect(row.find('form.rt__alias-form').exists()).toBe(true)
  })

  it('keeps a group relation read-only when the backend does not mark it editable', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: groupRel, ownSide: null, otherSide: 'target', editable: false }])
    const { wrapper } = await mountTable({ inheritable: true })
    const row = rowWithText(wrapper, '盟約')
    expect(row.find('input[aria-label="種類 Kind"]').exists()).toBe(false)
    expect(row.find('form.rt__alias-form').exists()).toBe(false)
  })
})

describe('RelationsTable name lists', () => {
  it('lists each name as a row of the box, with copy and rename controls where editable', async () => {
    const { wrapper } = await mountTable()
    const items = rowFor(wrapper, '同伴')!.find('ul.rt__names').findAll('li.rt__name')
    expect(items).toHaveLength(1)
    expect(items[0].find('input[aria-label="重新命名 Rename 老夥伴"]').exists()).toBe(true)
    expect(items[0].find('button[aria-label^="複製引用"]').exists()).toBe(true)
    expect(items[0].find('button.rt__name-remove').exists()).toBe(true)
  })

  it('collapses a list of two or more names and expands it in place', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '隸屬')!
    const list = row.find('.rt__side--other').find('ul.rt__names')
    expect(list.findAll('li.rt__name')).toHaveLength(1)
    await row.find(`button[aria-controls="${list.attributes('id')}"]`).trigger('click')
    expect(list.findAll('li.rt__name')).toHaveLength(2)
  })

  it('separates names with a thin border line inside one box, not pill chips', () => {
    expect(readRule('.rt__names')).toMatch(/border:\s*1px solid var\(--border\)/)
    expect(readRule('.rt__name')).toMatch(/border-bottom:\s*1px solid var\(--border\)/)
    expect(tableSource).not.toContain('nl-pill')
  })

  it('truncates long names and the group badge instead of widening the table', () => {
    expect(readRule('.rt__name-text')).toMatch(/overflow:\s*hidden/)
    expect(readRule('.rt__name-text')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.rt__origin')).toMatch(/max-width:\s*12em/)
    expect(readRule('.rt__origin')).toMatch(/color:\s*var\(--ink\)/)
  })
})

function readRule(selector: string): string {
  const css = ['RelationsTable.vue', 'AliasList.vue']
    .map((file) => readFileSync(resolve(process.cwd(), `src/components/db/entry/${file}`), 'utf8'))
    .join('\n')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

const NO_ALIASES = '此端沒有別名 No aliases on this side'

function aliasCellOf(row: ReturnType<typeof rowFor>) {
  return row!.find('td.rt__aliases-cell')
}

describe('RelationsTable aliases column', () => {
  it('gives the aliases switch its own column after the two-way column', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.findAll('thead th')[2].text()).toBe('別名 Aliases')
    const cell = aliasCellOf(rowFor(wrapper, '同伴'))
    expect(cell.find('button[role="switch"][data-testid="aliases-switch"]').exists()).toBe(true)
    expect(cell.find('.rt__sentence').exists()).toBe(false)
  })

  it('names the relation and the other entry on the switch', async () => {
    const { wrapper } = await mountTable()
    const switchButton = aliasCellOf(rowFor(wrapper, '同伴')).find('button[role="switch"]')
    expect(switchButton.attributes('aria-label')).toBe('同伴 · 沈舟 別名 Aliases')
    expect(switchButton.element.tagName).toBe('BUTTON')
  })

  it('shows only a centered X on the end that holds no aliases of a one-way relation', async () => {
    const { wrapper } = await mountTable()
    const cell = aliasCellOf(rowFor(wrapper, '隸屬'))
    const mark = cell.find(`[aria-label="${NO_ALIASES}"]`)
    expect(mark.exists()).toBe(true)
    expect(mark.attributes('title')).toBe(NO_ALIASES)
    expect(cell.find('button').exists()).toBe(false)
    expect(cell.find('input').exists()).toBe(false)
    expect(cell.text()).toBe('')
  })

  it('keeps the switch and no X on the end that holds the aliases of a one-way relation', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: relations[0], ownSide: 'target', otherSide: null, editable: true }])
    const { wrapper } = await mountTable({ entryId: 'e2' })
    const cell = aliasCellOf(rowFor(wrapper, '隸屬'))
    expect(cell.find('button[role="switch"]').exists()).toBe(true)
    expect(cell.find(`[aria-label="${NO_ALIASES}"]`).exists()).toBe(false)
  })

  it('keeps the switch on both ends of a two-way relation', async () => {
    const { wrapper } = await mountTable()
    expect(aliasCellOf(rowFor(wrapper, '同伴')).find('button[role="switch"]').exists()).toBe(true)
    expect(aliasCellOf(rowFor(wrapper, '同伴')).find(`[aria-label="${NO_ALIASES}"]`).exists()).toBe(false)
  })

  it('sends the switch with the entry that holds the aliases', async () => {
    vi.mocked(listRelationEnds).mockResolvedValue([{ relation: relations[0], ownSide: 'target', otherSide: null, editable: true }])
    const { wrapper } = await mountTable({ entryId: 'e2' })
    await aliasCellOf(rowFor(wrapper, '隸屬')).find('button[role="switch"]').trigger('click')
    await flushPromises()
    expect(setRelationAliasesEnabled).toHaveBeenCalledWith('e2', 'r1', false)
  })

  it('keeps the switch out of the names cell', async () => {
    const { wrapper } = await mountTable()
    const row = rowFor(wrapper, '同伴')!
    expect(row.findAll('td.rt__names-cell [data-testid="aliases-switch"]')).toHaveLength(0)
  })

  it('has five header cells and five cells in each row, with both sides in one names cell', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.findAll('thead th')).toHaveLength(5)
    expect(wrapper.findAll('thead th')[3].text()).toBe('雙方的別名 Names for each other')
    const row = rowFor(wrapper, '同伴')!
    expect(row.findAll('td')).toHaveLength(5)
    expect(row.findAll('td.rt__names-cell .rt__side-label').map((l) => l.text())).toEqual([
      '對方對此條目的別名 Their names for this',
      '此條目對對方的別名 Names here for them',
    ])
  })

  it('keeps the aliases column one line wide in the stylesheet', () => {
    expect(tableSource).toMatch(/\.rt__aliases-col\s*\{[^}]*white-space:\s*nowrap/)
    expect(tableSource).toMatch(/\.rt__aliases-cell\s*\{[^}]*width:\s*\d+em/)
  })
})

describe('RelationsTable add row lock', () => {
  beforeEach(() => {
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(relations[0])])
  })

  it('dims and disables the add-relation form of a group entry until it inherits', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(false)
    const { wrapper } = await mountTable({ inheritable: true })
    const form = wrapper.find('tfoot.rt__add')
    expect(form.classes()).toContain('nl-locked')
    expect(form.attributes('aria-disabled')).toBe('true')
    expect(form.attributes('inert')).toBeDefined()
  })

  it('enables the add-relation form once the group entry inherits', async () => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    const { wrapper } = await mountTable({ inheritable: true })
    const form = wrapper.find('tfoot.rt__add')
    expect(form.classes()).not.toContain('nl-locked')
    expect(form.attributes('aria-disabled')).toBeUndefined()
    expect(form.attributes('inert')).toBeUndefined()
  })

  it('leaves the add-relation form of a project-owned entry undimmed', async () => {
    const { wrapper } = await mountTable()
    expect(wrapper.find('tfoot.rt__add').classes()).not.toContain('nl-locked')
    expect(wrapper.find('tfoot.rt__add').attributes('inert')).toBeUndefined()
  })
})

describe('RelationsTable restore preview', () => {
  beforeEach(() => {
    vi.mocked(isEntryRelationsInherited).mockResolvedValue(true)
    vi.mocked(listRelationEnds).mockResolvedValue([endOf(relations[0])])
    vi.mocked(previewRestoreEntryRelations).mockResolvedValue(2)
  })

  it('asks with the number of project relations the restore removes', async () => {
    const { wrapper, confirm } = await mountTable({ inheritable: true })
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(previewRestoreEntryRelations).toHaveBeenCalledWith('e1')
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('移除專案中 2 條') }))
    expect(restoreEntryRelations).not.toHaveBeenCalled()
  })

  it('still asks when the restore removes no project relation', async () => {
    vi.mocked(previewRestoreEntryRelations).mockResolvedValue(0)
    const { wrapper, confirm } = await mountTable({ inheritable: true })
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('移除專案中 0 條') }))
  })

  it('shows one message and does not ask when the count fails', async () => {
    vi.mocked(previewRestoreEntryRelations).mockRejectedValue(new Error('locked'))
    const { wrapper, confirm, pushError } = await mountTable({ inheritable: true })
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    await wrapper.find('.rt__restore').trigger('click')
    await flushPromises()
    expect(pushError).toHaveBeenCalledTimes(1)
    expect(ask).not.toHaveBeenCalled()
    expect(restoreEntryRelations).not.toHaveBeenCalled()
  })
})

describe('RelationsTable narrow layout', () => {
  const read = (name: string) => readFileSync(resolve(process.cwd(), `src/components/db/entry/${name}.vue`), 'utf8')
  const table = read('RelationsTable')

  it('stacks each relation in a narrow panel instead of scrolling under a fixed column', () => {
    expect(table).toMatch(/\n\.rt \{[^}]*container-type:\s*inline-size/)
    const narrow = table.slice(table.indexOf('@container (max-width: 719px)'))
    expect(narrow).toMatch(/\.rt__table tr \{[^}]*display:\s*grid/)
    expect(narrow).toMatch(/\.rt__table td\.rt__actions-cell \{[^}]*position:\s*static/)
  })

  it('hides the empty switch cell of a locked row, which the flex rule for switch cells would otherwise show', () => {
    const narrow = table.slice(table.indexOf('@container (max-width: 719px)'))
    expect(narrow).toMatch(/\.rt__table tr > td:empty \{\s*display:\s*none/)
  })

  it('keeps table semantics when the rows stop displaying as a table', () => {
    expect(table).toMatch(/<table class="rt__table" role="table">/)
    for (const name of ['RelationsTable', 'RelationAliasesCell', 'RelationAddForm']) {
      for (const tag of read(name).match(/<(td|th|tr|tbody|thead|tfoot)\b[^>]*>/g) ?? []) expect(tag).toMatch(/role="/)
    }
  })

  it('labels the two switches in the stacked rows without repeating them to screen readers', () => {
    expect(table).toMatch(/<span class="rt__cell-label" aria-hidden="true">\{\{ label\('雙向', 'Two-way'\) \}\}<\/span>/)
    expect(read('RelationAliasesCell')).toMatch(/<span class="rt__cell-label" aria-hidden="true">\{\{ label\('別名', 'Aliases'\) \}\}<\/span>/)
  })
})
