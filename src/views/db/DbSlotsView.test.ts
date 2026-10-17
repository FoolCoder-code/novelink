import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { saveSlots } from '@/api/save'
import { getTypeCounts } from '@/api/summary'
import { listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import DbSlotsView from './DbSlotsView.vue'

vi.mock('@/api/world')
vi.mock('@/api/save')
vi.mock('@/api/summary')
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0 },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1 },
  source: 'group',
}

const ageOptions = '{"integer":true,"min":null,"max":null,"unit":"歲"}'

const savedSlots: Slot[] = [
  { id: 's1', typeId: 't-char', name: '全名', kind: 'TEXT', required: true, showInList: true, optionsJson: null, sort: 0 },
  { id: 's2', typeId: 't-char', name: '年齡', kind: 'NUMBER', required: false, showInList: false, optionsJson: ageOptions, sort: 1 },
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
    expect(wrapper.find('.dsv__chip').text()).toContain('角色')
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
    expect(wrapper.find('.nl-help--error').text()).toBe('請輸入欄位名稱 Enter a field name')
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

  it('shows a read-only banner and disables editing for a group type in a project session', async () => {
    const { wrapper } = await mountAt('/db/t-fac/slots', 'project')
    const note = wrapper.find('[role="note"]')
    expect(note.text()).toBe('這是群組的類型，請在群組中修改 This type belongs to the group')
    expect(button(wrapper, '新增欄位 Add field').attributes('disabled')).toBeDefined()
    expect(button(wrapper, '儲存 Save').attributes('disabled')).toBeDefined()
    await selectRow(wrapper, 0)
    expect(wrapper.find('input[type="text"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    for (const move of wrapper.findAll('[aria-label^="上移"], [aria-label^="下移"]')) {
      expect(move.attributes('disabled')).toBeDefined()
    }
  })

  it('stays editable for a group type inside a group session', async () => {
    const { wrapper } = await mountAt('/group/db/t-fac/slots', 'group')
    expect(wrapper.find('[role="note"]').exists()).toBe(false)
    expect(button(wrapper, '新增欄位 Add field').attributes('disabled')).toBeUndefined()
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
