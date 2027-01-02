import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getSetting, setSetting } from '@/api/registry'
import { saveSlots } from '@/api/save'
import { getTypeCounts } from '@/api/summary'
import {
  clearProjectSlotOverride,
  createProjectSlot,
  deleteProjectSlot,
  listSlots,
  listTypes,
  reorderProjectSlots,
  setProjectSlotOverride,
  updateProjectSlot,
  type EffectiveType,
  type Slot,
} from '@/api/world'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSlotPresetsStore, type SlotPreset } from '@/stores/slotPresets'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import DbSlotsView from './DbSlotsView.vue'
import { menuItems as openMenuItems } from '@/bodyPopups'

vi.mock('@/api/registry')
vi.mock('@/api/world')
vi.mock('@/api/save')
vi.mock('@/api/summary')
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'group',
}

const ageOptions = '{"integer":true,"min":null,"max":null,"unit":"歲"}'

const savedSlots: Slot[] = [
  { id: 's1', typeId: 't-char', name: '全名', kind: 'TEXT', required: true, showInList: true, optionsJson: null, sort: 0, systemKey: null, system: false },
  { id: 's2', typeId: 't-char', name: '年齡', kind: 'NUMBER', required: false, showInList: false, optionsJson: ageOptions, sort: 1, systemKey: null, system: false },
]

const groupSlots: Slot[] = [
  { id: 'g1', typeId: 't-fac', name: '身分', kind: 'TEXT', required: false, showInList: false, optionsJson: null, sort: 0, origin: 'group', systemKey: null, system: false },
  { id: 'g2', typeId: 't-fac', name: '出生地', kind: 'TEXT', required: false, showInList: false, optionsJson: null, sort: 1, origin: 'group', systemKey: null, system: false },
]

const projectSlots: Slot[] = [
  { id: 'p1', typeId: 't-fac', name: '外號', kind: 'TEXT', required: false, showInList: false, optionsJson: null, sort: 0, origin: 'project', systemKey: null, system: false },
  { id: 'p2', typeId: 't-fac', name: '座右銘', kind: 'TEXT', required: false, showInList: false, optionsJson: null, sort: 1, origin: 'project', systemKey: null, system: false },
]

const EditorStub = defineComponent({
  name: 'SlotOptionsEditor',
  props: ['kind', 'options', 'typeChoices', 'disabled'],
  emits: ['update:options'],
  render() {
    return h('div', { class: 'editor-stub' })
  },
})

const Blank = { render: () => h('div') }
const Root = { render: () => h(RouterView) }

const wrappers: VueWrapper[] = []

async function mountAt(path: string, kind: 'project' | 'group' = 'project') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  useDbStore().types = [characters, factions]
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db', component: Blank },
      { path: '/group/db', component: Blank },
      { path: '/other', component: Blank },
      { path: '/db/:typeId/slots', component: DbSlotsView },
      { path: '/group/db/:typeId/slots', component: DbSlotsView },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(Root, {
    global: { plugins: [pinia, router], stubs: { SlotOptionsEditor: EditorStub } },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router, dirty: useDirtyStore() }
}

function button(wrapper: VueWrapper, label: string) {
  const found = wrapper.findAll('button').find((b) => b.text() === label)
  if (!found) throw new Error(`no button ${label}`)
  return found
}

function selectRow(wrapper: VueWrapper, index: number) {
  return wrapper.findAll('.st__name')[index].trigger('click')
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentWindow).mockReturnValue({
    onCloseRequested: vi.fn(async () => () => {}),
  } as unknown as ReturnType<typeof getCurrentWindow>)
  vi.mocked(listSlots).mockImplementation(async () => structuredClone(savedSlots))
  vi.mocked(listTypes).mockResolvedValue([characters, factions])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount()
})

describe('DbSlotsView', () => {
  it('loads the type slots and renders the heading, breadcrumb and table', async () => {
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(listSlots).toHaveBeenCalledWith('t-char')
    expect(wrapper.find('h1').text()).toBe('欄位設計 Slots')
    expect(wrapper.text()).toContain('設定庫 DB / 角色')
    expect(wrapper.find('.nl-etag').text()).toContain('角色')
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
  })

  it('shows the placeholder inspector until a row is selected', async () => {
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(wrapper.text()).toContain('選擇左側欄位以編輯')
    await selectRow(wrapper, 1)
    expect(wrapper.find('input[type="text"]').element).toHaveProperty('value', '年齡')
  })

  it('shows a not-found message with a link back to the DB', async () => {
    const { wrapper } = await mountAt('/db/nope/slots')
    expect(wrapper.text()).toContain('找不到此類型 Type not found')
    expect(wrapper.find('a').attributes('href')).toBe('/db')
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('links back to the group DB under the group prefix', async () => {
    const { wrapper } = await mountAt('/group/db/nope/slots', 'group')
    expect(wrapper.find('a').attributes('href')).toBe('/group/db')
  })

  it('registers the unsaved guard for this type and marks it dirty on edit', async () => {
    const { wrapper, dirty } = await mountAt('/db/t-char/slots')
    expect(dirty.sources.has('slots:t-char')).toBe(true)
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    expect(dirty.dirtyIds).toContain('slots:t-char')
  })

  it('saves the edited drafts, then rebases and reloads', async () => {
    vi.mocked(saveSlots).mockResolvedValue([{ ...savedSlots[0], name: '姓名' }, savedSlots[1]])
    const { wrapper, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledWith('t-char', [
      { id: 's1', name: '姓名', kind: 'TEXT', required: true, showInList: true, optionsJson: null },
      { id: 's2', name: '年齡', kind: 'NUMBER', required: false, showInList: false, optionsJson: ageOptions },
    ])
    expect(listSlots).toHaveBeenCalledTimes(2)
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeDefined()
    expect(dirty.dirtyIds).not.toContain('slots:t-char')
  })

  it('keeps the selection on the same row after saving', async () => {
    vi.mocked(saveSlots).mockResolvedValue([savedSlots[0], { ...savedSlots[1], name: '年齡A' }])
    const { wrapper } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 1)
    await wrapper.find('input[type="text"]').setValue('年齡A')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('tbody tr')[1].attributes('aria-current')).toBe('true')
    expect(wrapper.find('input[type="text"]').element).toHaveProperty('value', '年齡A')
  })

  it('adds a new row and saves it with a null id', async () => {
    vi.mocked(saveSlots).mockResolvedValue(savedSlots)
    const { wrapper } = await mountAt('/db/t-char/slots')
    await button(wrapper, '新增欄位 Add field').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledWith('t-char', expect.arrayContaining([
      { id: null, name: '新欄位', kind: 'TEXT', required: false, showInList: false, optionsJson: null },
    ]))
  })

  it('saves a reordered list', async () => {
    vi.mocked(saveSlots).mockResolvedValue(savedSlots)
    const { wrapper } = await mountAt('/db/t-char/slots')
    await wrapper.findAll('[aria-label="下移 Move down"]')[0].trigger('click')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    const drafts = vi.mocked(saveSlots).mock.calls[0][1]
    expect(drafts.map((d) => d.id)).toEqual(['s2', 's1'])
  })

  it('deletes a slot through the two-step confirm and saves without it', async () => {
    vi.mocked(saveSlots).mockResolvedValue([savedSlots[0]])
    const { wrapper } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 1)
    await button(wrapper, '刪除欄位 Delete field').trigger('click')
    await button(wrapper, '確定 Confirm').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledWith('t-char', [expect.objectContaining({ id: 's1' })])
  })

  it('disables save until the draft is dirty', async () => {
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeDefined()
  })

  it('disables save while a name is invalid and does not call the API', async () => {
    const { wrapper } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('   ')
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeDefined()
    expect(wrapper.find('.nl-help--error').exists()).toBe(false)
    expect(wrapper.find('.st__name[aria-invalid="true"]').exists()).toBe(true)
    expect(saveSlots).not.toHaveBeenCalled()
  })

  it('blocks leaving with an invalid draft and focuses the bad row', async () => {
    const { wrapper, router, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('')
    const nav = router.push('/other')
    await flushPromises()
    dirty.answer('save')
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/slots')
    expect(saveSlots).not.toHaveBeenCalled()
    expect(dirty.isDirty).toBe(true)
    expect(useToastStore().current).toMatchObject({ text: '請先修正標示的欄位 Fix the marked fields first', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('saves a valid draft when the user chooses save on leave', async () => {
    vi.mocked(saveSlots).mockResolvedValue(savedSlots)
    const { wrapper, router, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    const nav = router.push('/other')
    await flushPromises()
    dirty.answer('save')
    await nav
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/other')
  })

  it('asks before switching type from the sidebar with a dirty draft and stays on cancel', async () => {
    const { wrapper, router, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    const nav = router.push('/db/t-fac/slots')
    await flushPromises()
    expect(dirty.confirmOpen).toBe(true)
    dirty.answer('cancel')
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/slots')
    expect(dirty.isDirty).toBe(true)
  })

  it('resets the selected slot and loads the new type when a switch is discarded', async () => {
    const { wrapper, router, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    const nav = router.push('/db/t-fac/slots')
    await flushPromises()
    dirty.answer('discard')
    await nav
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-fac/slots')
    expect(listSlots).toHaveBeenLastCalledWith('t-fac')
    expect(wrapper.text()).toContain('選擇左側欄位以編輯')
    expect(dirty.isDirty).toBe(false)
  })

  it('pushes the API error as a toast and keeps the draft dirty', async () => {
    vi.mocked(saveSlots).mockRejectedValue({ code: 'invalid', message: '欄位名稱不可用' })
    const { wrapper, dirty } = await mountAt('/db/t-char/slots')
    await selectRow(wrapper, 0)
    await wrapper.find('input[type="text"]').setValue('姓名')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '欄位名稱不可用', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeUndefined()
    expect(dirty.dirtyIds).toContain('slots:t-char')
  })

  it('pushes a load failure as a toast and renders no inline alert', async () => {
    vi.mocked(listSlots).mockRejectedValue({ code: 'sqlite', message: '欄位讀取失敗' })
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(useToastStore().current?.text).toBe('欄位讀取失敗')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('shows group rows read-only with a group tag and project rows with a project tag', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    expect(wrapper.find('[role="note"]').exists()).toBe(false)
    const tags = wrapper.findAll('.st__origin').map((tag) => tag.text())
    expect(tags).toEqual(['群組 Group', '群組 Group', '專案 Project', '專案 Project'])
    const [groupRow, , projectRow] = wrapper.findAll('tbody tr')
    expect(groupRow.findAll('[aria-label^="上移"], [aria-label^="下移"]')).toHaveLength(0)
    expect(projectRow.findAll('[aria-label^="上移"], [aria-label^="下移"]')).toHaveLength(2)
    expect(button(wrapper, '新增欄位 Add field').attributes('disabled')).toBeUndefined()
    await selectRow(wrapper, 0)
    expect(wrapper.find('input[type="text"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    expect(button(wrapper, '刪除欄位 Delete field').attributes('disabled')).toBeDefined()
    await selectRow(wrapper, 2)
    expect(wrapper.find('input[type="text"]').attributes('disabled')).toBeUndefined()
  })

  it('adds a project field to a group type and saves only project slots', async () => {
    vi.mocked(listSlots).mockResolvedValue(groupSlots)
    vi.mocked(createProjectSlot).mockResolvedValue({ ...projectSlots[0], id: 'p3', name: '幸運數' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await button(wrapper, '新增欄位 Add field').trigger('click')
    await wrapper.find('input[type="text"]').setValue('幸運數')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(createProjectSlot).toHaveBeenCalledWith('t-fac', '幸運數', 'TEXT', false, false, null)
    expect(updateProjectSlot).not.toHaveBeenCalled()
    expect(deleteProjectSlot).not.toHaveBeenCalled()
    expect(reorderProjectSlots).not.toHaveBeenCalled()
    expect(saveSlots).not.toHaveBeenCalled()
    expect(listSlots).toHaveBeenCalledTimes(2)
  })

  it('edits, deletes and reorders project slots in one save, deletes first and reorder last', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots, { ...projectSlots[1], id: 'p3', name: '第三' }])
    vi.mocked(updateProjectSlot).mockResolvedValue(projectSlots[0])
    vi.mocked(deleteProjectSlot).mockResolvedValue(undefined)
    vi.mocked(reorderProjectSlots).mockResolvedValue(undefined)
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await selectRow(wrapper, 2)
    await wrapper.find('input[type="text"]').setValue('綽號')
    await selectRow(wrapper, 4)
    await button(wrapper, '刪除欄位 Delete field').trigger('click')
    await button(wrapper, '確定 Confirm').trigger('click')
    await wrapper.findAll('[aria-label="上移 Move up"]')[1].trigger('click')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(updateProjectSlot).toHaveBeenCalledWith('p1', '綽號', false, false, null)
    expect(deleteProjectSlot).toHaveBeenCalledWith('p3')
    expect(reorderProjectSlots).toHaveBeenCalledWith('t-fac', ['p2', 'p1'])
    const calls = [
      vi.mocked(deleteProjectSlot).mock.invocationCallOrder[0],
      vi.mocked(updateProjectSlot).mock.invocationCallOrder[0],
      vi.mocked(reorderProjectSlots).mock.invocationCallOrder[0],
    ]
    expect(calls).toEqual([...calls].sort((a, b) => a - b))
    expect(saveSlots).not.toHaveBeenCalled()
  })

  it('pushes one toast and reloads the backend state when a project save fails', async () => {
    vi.mocked(listSlots).mockResolvedValue(groupSlots.concat(projectSlots))
    vi.mocked(updateProjectSlot).mockRejectedValue({ code: 'invalid', message: 'duplicate slot name: 綽號' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await selectRow(wrapper, 2)
    await wrapper.find('input[type="text"]').setValue('綽號')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: 'duplicate slot name: 綽號', kind: 'error' })
    expect(wrapper.findAll('.st__name').map((n) => n.text())).toEqual(['身分', '出生地', '外號', '座右銘'])
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(listSlots).toHaveBeenCalledTimes(2)
  })

  it('stops at a failed create, reloads, and makes no later calls', async () => {
    vi.mocked(listSlots).mockResolvedValue(groupSlots.concat(projectSlots))
    vi.mocked(createProjectSlot).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await button(wrapper, '新增欄位 Add field').trigger('click')
    await selectRow(wrapper, 1)
    await wrapper.find('input[type="text"]').setValue('幸運數')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('寫入失敗')
    expect(reorderProjectSlots).not.toHaveBeenCalled()
    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
  })

  it('keeps the batch save for a group type inside a group session', async () => {
    vi.mocked(listSlots).mockResolvedValue(groupSlots.map((slot) => ({ ...slot, origin: 'own' as const })))
    vi.mocked(saveSlots).mockResolvedValue(groupSlots)
    const { wrapper } = await mountAt('/group/db/t-fac/slots', 'group')
    expect(wrapper.find('[role="note"]').exists()).toBe(false)
    expect(wrapper.findAll('.st__origin')).toHaveLength(0)
    await wrapper.findAll('[aria-label="下移 Move down"]')[0].trigger('click')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledWith('t-fac', expect.arrayContaining([expect.objectContaining({ id: 'g1' })]))
    expect(createProjectSlot).not.toHaveBeenCalled()
    expect(reorderProjectSlots).not.toHaveBeenCalled()
  })
})

describe('DbSlotsView group overrides', () => {
  const overriddenSlots: Slot[] = [{ ...groupSlots[0], name: '出身', origin: 'overridden' }, groupSlots[1], ...projectSlots]

  it('offers Override only on group rows of a project window', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    const overrideButtons = wrapper.findAll('button').filter((b) => b.text() === '覆寫 Override')
    expect(overrideButtons).toHaveLength(2)
    expect(wrapper.findAll('tbody tr')[2].findAll('button').some((b) => b.text().includes('覆寫'))).toBe(false)
  })

  it('shows no override or revert action in a group window', async () => {
    vi.mocked(listSlots).mockResolvedValue(groupSlots.map((slot) => ({ ...slot, origin: 'own' as const })))
    const { wrapper } = await mountAt('/group/db/t-fac/slots', 'group')
    expect(wrapper.findAll('button').some((b) => /覆寫|還原/.test(b.text()))).toBe(false)
  })

  it('tags an overridden row 欄位已覆寫 Slot overridden', async () => {
    vi.mocked(listSlots).mockResolvedValue(overriddenSlots)
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    expect(wrapper.findAll('.st__origin').map((tag) => tag.text())).toEqual(['欄位已覆寫 Slot overridden', '群組 Group', '專案 Project', '專案 Project'])
  })

  it('opens the group row editable with its values, then saves the override with setProjectSlotOverride', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    vi.mocked(setProjectSlotOverride).mockResolvedValue(overriddenSlots[0])
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await button(wrapper, '覆寫 Override').trigger('click')
    const name = wrapper.find('input[type="text"]')
    expect(name.element).toHaveProperty('value', '身分')
    expect(name.attributes('disabled')).toBeUndefined()
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('覆寫會取代整個欄位定義(種類除外)')
    await name.setValue('出身')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(setProjectSlotOverride).toHaveBeenCalledWith('g1', '出身', false, false, null)
    expect(saveSlots).not.toHaveBeenCalled()
  })

  it('saves overrides before creates in one save', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    vi.mocked(setProjectSlotOverride).mockResolvedValue(overriddenSlots[0])
    vi.mocked(createProjectSlot).mockResolvedValue({ ...projectSlots[0], id: 'p3', name: '幸運數' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await button(wrapper, '覆寫 Override').trigger('click')
    await wrapper.find('input[type="text"]').setValue('出身')
    await button(wrapper, '新增欄位 Add field').trigger('click')
    await wrapper.find('input[type="text"]').setValue('幸運數')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(vi.mocked(setProjectSlotOverride).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createProjectSlot).mock.invocationCallOrder[0],
    )
  })

  it('pushes one toast and reloads the backend state when an override save fails', async () => {
    vi.mocked(listSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    vi.mocked(setProjectSlotOverride).mockRejectedValue({ code: 'invalid', message: 'duplicate slot name: 綽號' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await button(wrapper, '覆寫 Override').trigger('click')
    await wrapper.find('input[type="text"]').setValue('綽號')
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: 'duplicate slot name: 綽號', kind: 'error' })
    expect(wrapper.findAll('.st__name').map((n) => n.text())).toEqual(['身分', '出生地', '外號', '座右銘'])
    expect(listSlots).toHaveBeenCalledTimes(2)
  })

  it('reverts an overridden row after confirm and reloads the group definition', async () => {
    vi.mocked(listSlots).mockResolvedValueOnce(overriddenSlots).mockResolvedValue([...groupSlots, ...projectSlots])
    vi.mocked(clearProjectSlotOverride).mockResolvedValue(groupSlots[0])
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    const pending = button(wrapper, '還原為群組 Revert to group').trigger('click')
    await flushPromises()
    expect(useConfirmStore().request).not.toBeNull()
    expect(clearProjectSlotOverride).not.toHaveBeenCalled()
    useConfirmStore().answer(true)
    await pending
    await flushPromises()
    expect(clearProjectSlotOverride).toHaveBeenCalledWith('g1')
    expect(wrapper.findAll('.st__name')[0].text()).toBe('身分')
  })

  it('keeps the override when the revert is declined', async () => {
    vi.mocked(listSlots).mockResolvedValue(overriddenSlots)
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    const pending = button(wrapper, '還原為群組 Revert to group').trigger('click')
    await flushPromises()
    useConfirmStore().answer(false)
    await pending
    await flushPromises()
    expect(clearProjectSlotOverride).not.toHaveBeenCalled()
    expect(wrapper.findAll('.st__name')[0].text()).toBe('出身')
  })

  it('blocks a revert while the draft has unsaved edits', async () => {
    vi.mocked(listSlots).mockResolvedValue(overriddenSlots)
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    await selectRow(wrapper, 2)
    await wrapper.find('input[type="text"]').setValue('綽號')
    await button(wrapper, '還原為群組 Revert to group').trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('請先儲存或放棄變更')
    expect(useConfirmStore().request).toBeNull()
    expect(clearProjectSlotOverride).not.toHaveBeenCalled()
  })

  it('pushes one toast and reloads when a revert fails', async () => {
    vi.mocked(listSlots).mockResolvedValue(overriddenSlots)
    vi.mocked(clearProjectSlotOverride).mockRejectedValue({ code: 'invalid', message: '找不到此覆寫' })
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    const pending = button(wrapper, '還原為群組 Revert to group').trigger('click')
    await flushPromises()
    useConfirmStore().answer(true)
    await pending
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '找不到此覆寫', kind: 'error' })
    expect(wrapper.findAll('.st__name')[0].text()).toBe('出身')
    expect(listSlots).toHaveBeenCalledTimes(2)
  })
})

describe('DbSlotsView language', () => {
  afterEach(() => {
    localStorage.setItem('novelink.primaryLanguage', 'zh-Hant')
    localStorage.setItem('novelink.secondaryLanguage', 'en')
  })

  it('shows English only when primary is English and secondary is off', async () => {
    localStorage.setItem('novelink.primaryLanguage', 'en')
    localStorage.setItem('novelink.secondaryLanguage', 'off')
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(wrapper.find('h1').text()).toBe('Slots')
    expect(wrapper.find('nav').attributes('aria-label')).toBe('Breadcrumb')
  })
})

describe('DbSlotsView add from preset', () => {
  const presets: SlotPreset[] = [
    { id: 'pr1', name: '陣營', kind: 'SELECT', options: ['正派', '反派'] },
    { id: 'pr2', name: '年齡', kind: 'NUMBER', defaultValue: 18 },
  ]

  function menuItems(_wrapper: VueWrapper) {
    return openMenuItems('menuitem')
  }

  it('disables the menu with a note when no presets exist', async () => {
    const { wrapper } = await mountAt('/db/t-char/slots')
    expect(button(wrapper, '從預設新增 Add from preset').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.sdm__help').text()).toContain('全域設定')
  })

  it('adds a draft named after the preset with copies of its options', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(presets))
    vi.mocked(saveSlots).mockResolvedValue(savedSlots)
    const { wrapper } = await mountAt('/db/t-char/slots')
    await button(wrapper, '從預設新增 Add from preset').trigger('click')
    expect(menuItems(wrapper).map((item) => item.text())).toEqual(['陣營SELECT', '年齡NUMBER'])
    await menuItems(wrapper)[0]!.trigger('click')
    await flushPromises()
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    expect(saveSlots).toHaveBeenCalledWith('t-char', expect.arrayContaining([
      expect.objectContaining({ id: null, name: '陣營', kind: 'SELECT' }),
    ]))
    const saved = vi.mocked(saveSlots).mock.calls[0]![1].find((draft) => draft.name === '陣營')!
    expect(JSON.parse(saved.optionsJson!).choices.map((choice: { label: string }) => choice.label)).toEqual(['正派', '反派'])
  })

  it('keeps the copied options when the preset changes later, and the preset when the draft changes', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(presets))
    vi.mocked(saveSlots).mockResolvedValue(savedSlots)
    const { wrapper } = await mountAt('/db/t-char/slots')
    const store = useSlotPresetsStore()
    await button(wrapper, '從預設新增 Add from preset').trigger('click')
    await menuItems(wrapper)[0]!.trigger('click')
    await store.save({ id: 'pr1', name: '陣營改', kind: 'SELECT', options: ['甲'] })
    await button(wrapper, '儲存 Save').trigger('click')
    await flushPromises()
    const saved = vi.mocked(saveSlots).mock.calls[0]![1].find((draft) => draft.name === '陣營')!
    expect(JSON.parse(saved.optionsJson!).choices.map((choice: { label: string }) => choice.label)).toEqual(['正派', '反派'])
    expect(store.presets[0]).toMatchObject({ name: '陣營改', options: ['甲'] })
  })
})

describe('DbSlotsView layout', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/views/db/DbSlotsView.vue'), 'utf8')

  it('stacks the inspector under the table by the width of the page, not the window', () => {
    expect(sfc).toMatch(/\.dsv \{[^}]*container-type:\s*inline-size/)
    expect(sfc).toMatch(/@container \(max-width: \d+px\) \{\s*\.dsv__body \{\s*grid-template-columns:\s*minmax\(0, 1fr\)/)
    expect(sfc).not.toMatch(/@media \(max-width/)
  })
})
