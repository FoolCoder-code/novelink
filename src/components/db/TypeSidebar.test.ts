import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { listRegistryProjects } from '@/api/registry'
import { getTypeCounts } from '@/api/summary'
import { deleteType, listTypes, type EffectiveType } from '@/api/world'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useTypeHealthStore } from '@/stores/typeHealth'
import NewTypeDialog from './NewTypeDialog.vue'
import TypeSidebar from './TypeSidebar.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')
vi.mock('@/api/registry')

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'group',
}

const stub = { render: () => null }

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db', component: stub },
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/slots', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/db/:typeId/:entryId/relations', component: stub },
      { path: '/group/db', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/slots', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
}

async function setup(
  path = '/db/t-char',
  kind: 'project' | 'group' = 'project',
  inherited: Record<string, number> = {},
  types: EffectiveType[] = [characters, factions],
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = types
  db.counts = { 't-char': 24, 't-fac': 6 }
  db.inheritedCounts = { 't-char': 0, 't-fac': 0, ...inherited }
  const router = makeRouter()
  await router.push(path)
  await router.isReady()
  const wrapper = mount(TypeSidebar, { global: { plugins: [pinia, router] } })
  return { wrapper, router, db }
}

function row(wrapper: ReturnType<typeof mount>, index: number) {
  return wrapper.findAll('nav a')[index]
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('TypeSidebar', () => {
  it('shows the heading and a labelled type list', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('h2').text()).toBe('設定庫 DB')
    expect(wrapper.find('nav[aria-label="類型 Types"]').exists()).toBe(true)
    expect(wrapper.findAll('nav a').map((a) => a.text())).toEqual(['角色24', '勢力6'])
  })

  it('shows each type with its shape and entry count', async () => {
    const { wrapper } = await setup()
    expect(row(wrapper, 0).find('svg').exists()).toBe(true)
    expect(row(wrapper, 0).find('.dbs__count').text()).toBe('24')
  })

  it('marks the type in the URL as the current page', async () => {
    const { wrapper } = await setup('/db/t-char')
    expect(row(wrapper, 0).attributes('aria-current')).toBe('page')
    expect(row(wrapper, 1).attributes('aria-current')).toBeUndefined()
  })

  it('drops the group text tag on the project DB page', async () => {
    const { wrapper } = await setup()
    expect(row(wrapper, 1).find('.dbs__group').exists()).toBe(false)
    expect(row(wrapper, 1).text()).not.toContain('群組 Group')
  })

  it('keeps the group text tag on the group DB page', async () => {
    const { wrapper } = await setup('/group/db/t-fac', 'group')
    const tag = row(wrapper, 1).find('[title="群組類型 Group type"]')
    expect(tag.text()).toBe('群組 Group')
  })

  it('renders the inherited arrow, count, separator and own count', async () => {
    const { wrapper } = await setup('/db/t-char', 'project', { 't-char': 3 })
    const tally = row(wrapper, 0).find('.dbs__tally')
    expect(tally.find('.dbs__inherited').text()).toBe('3')
    expect(tally.find('.dbs__sep').text()).toBe('|')
    expect(tally.find('.dbs__count').text()).toBe('24')
    expect(tally.text()).toBe('3|24')
    expect(tally.find('.dbs__sep').attributes('aria-hidden')).toBe('true')
  })

  it('gives the arrow an accessible name and a title with the count', async () => {
    const { wrapper } = await setup('/db/t-char', 'project', { 't-char': 3 })
    const arrow = row(wrapper, 0).find('.dbs__inherited svg')
    expect(arrow.attributes('role')).toBe('img')
    expect(arrow.attributes('aria-label')).toBe('從群組繼承 Inherited from group')
    expect(row(wrapper, 0).find('.dbs__inherited').attributes('title')).toBe(
      '繼承自群組 3 個 Inherited from the group',
    )
  })

  it('shows no arrow or separator when the inherited count is zero', async () => {
    const { wrapper } = await setup('/db/t-char', 'project', { 't-char': 0 })
    const tally = row(wrapper, 0).find('.dbs__tally')
    expect(tally.find('.dbs__inherited').exists()).toBe(false)
    expect(tally.find('.dbs__sep').exists()).toBe(false)
    expect(tally.text()).toBe('24')
  })

  it('keeps the version switch out of the heading row; the shell foot owns it', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('.dbs__head .vs').exists()).toBe(false)
    expect(wrapper.find('.dbs__head h2').text()).toBe('設定庫 DB')
  })

  it('links rows to the project DB prefix', async () => {
    const { wrapper } = await setup()
    expect(row(wrapper, 0).attributes('href')).toBe('/db/t-char')
  })

  it('links rows to the group DB prefix in a group session', async () => {
    const { wrapper } = await setup('/group/db/t-char', 'group')
    expect(row(wrapper, 0).attributes('href')).toBe('/group/db/t-char')
  })

  function slotsButton(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
    return wrapper.findAll('button').find((b) => b.text().includes('欄位設計'))!
  }

  describe('pressed slots button style', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/TypeSidebar.vue'), 'utf8')
    const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
    const pressed = sfc.match(/\.dbs__foot \.nl-btn\[aria-pressed='true'\] \{([^}]*)\}/)?.[1] ?? ''

    it('uses the selected-item tint and accent text, not a solid accent fill', () => {
      expect(pressed).toMatch(/background\s*:\s*var\(--accent-tint\)/)
      expect(pressed).toMatch(/color\s*:\s*var\(--accent-text\)/)
      expect(pressed).toMatch(/border-color\s*:\s*var\(--accent-text\)/)
      expect(pressed).not.toMatch(/var\(--accent\)|var\(--on-accent\)|#|rgb/)
    })

    it('has no solid hover override for the pressed state', () => {
      expect(sfc).not.toMatch(/aria-pressed='true'\]:hover/)
    })

    it('uses tint and text tokens defined for both themes', () => {
      expect(tokens.match(/--accent-tint:/g)).toHaveLength(2)
      expect(tokens.match(/--accent-text:/g)).toHaveLength(2)
    })
  })

  it('marks the slots button pressed on the slots route only', async () => {
    const onSlots = await setup('/db/t-char/slots')
    expect(slotsButton(onSlots.wrapper).attributes('aria-pressed')).toBe('true')
    const offSlots = await setup('/db/t-char/e1')
    expect(slotsButton(offSlots.wrapper).attributes('aria-pressed')).toBe('false')
  })

  it('opens the slots designer of the selected type when pressed off', async () => {
    const { wrapper, router } = await setup('/db/t-char')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/slots')
  })

  it('returns to the last entry when pressed on', async () => {
    const { wrapper, router } = await setup('/db/t-char/e1')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/slots')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1')
  })

  it('returns to the entry tab that was open', async () => {
    const { wrapper, router } = await setup('/db/t-char/e1/relations')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char/e1/relations')
  })

  it('keeps the last entry of each scope apart', async () => {
    const { wrapper, router } = await setup('/group/db/t-char/g1', 'group')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/group/db/t-char/g1')
  })

  it('falls back to the type entry list when no entry was open', async () => {
    const { wrapper, router } = await setup('/db/t-char/slots')
    await slotsButton(wrapper).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-char')
  })

  it('disables the slots action when no type is selected', async () => {
    const { wrapper } = await setup('/db')
    const slots = slotsButton(wrapper)
    expect(slots.attributes('disabled')).toBeDefined()
    expect(slots.attributes('aria-pressed')).toBe('false')
  })

  it('opens the new-type dialog and closes it on close', async () => {
    const { wrapper } = await setup()
    const dialog = () => wrapper.findComponent(NewTypeDialog)
    expect(dialog().props('open')).toBe(false)
    await wrapper.findAll('button').find((b) => b.text().includes('新增類型'))!.trigger('click')
    expect(dialog().props('open')).toBe(true)
    dialog().vm.$emit('close')
    await flushPromises()
    expect(dialog().props('open')).toBe(false)
  })

  it('draws the focus ring inset so it stays inside the list', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/ItemRow.vue'), 'utf8')
    expect(sfc).toMatch(
      /\.nl-item:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)[^}]*outline-offset:\s*-2px/,
    )
  })

  it('refreshes and opens the new type when the dialog creates one', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const { wrapper, router, db } = await setup()
    const refresh = vi.spyOn(db, 'refresh')
    await wrapper.findAll('button').find((b) => b.text().includes('新增類型'))!.trigger('click')
    wrapper.findComponent(NewTypeDialog).vm.$emit('created', 't-new')
    await flushPromises()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/db/t-new')
  })

  it('keeps the slots page when another type is clicked in the project scope', async () => {
    const { wrapper } = await setup('/db/t-char/slots')
    expect(row(wrapper, 1).attributes('href')).toBe('/db/t-fac/slots')
    expect(row(wrapper, 0).attributes('href')).toBe('/db/t-char/slots')
  })

  it('keeps the slots page when another type is clicked in the group scope', async () => {
    const { wrapper } = await setup('/group/db/t-char/slots', 'group')
    expect(row(wrapper, 1).attributes('href')).toBe('/group/db/t-fac/slots')
  })

  it('navigates to the other type slots page and keeps aria-current on the new route', async () => {
    const { wrapper, router } = await setup('/db/t-char/slots')
    await row(wrapper, 1).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-fac/slots')
    expect(row(wrapper, 0).attributes('aria-current')).toBeUndefined()
    expect(row(wrapper, 1).attributes('aria-current')).toBe('page')
  })

  it('leaves other type links on the plain type page', async () => {
    const { wrapper } = await setup('/db/t-char')
    expect(row(wrapper, 1).attributes('href')).toBe('/db/t-fac')
    const { wrapper: group } = await setup('/group/db/t-fac', 'group')
    expect(row(group, 0).attributes('href')).toBe('/group/db/t-char')
  })

  it('leaves type links unchanged on the bare DB page', async () => {
    const { wrapper } = await setup('/db')
    expect(row(wrapper, 0).attributes('href')).toBe('/db/t-char')
  })

  it('sends a newly created type to its overview even from the slots page', async () => {
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    vi.mocked(getTypeCounts).mockResolvedValue([])
    const { wrapper, router } = await setup('/db/t-char/slots')
    wrapper.findComponent(NewTypeDialog).vm.$emit('created', 't-new')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db/t-new')
  })
})

describe('TypeSidebar context menu and delete', () => {
  beforeEach(() => {
    vi.mocked(listRegistryProjects).mockResolvedValue([])
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    vi.mocked(getTypeCounts).mockResolvedValue([])
  })

  afterEach(() => {
    document.querySelectorAll('[role="menu"]').forEach((el) => el.remove())
  })

  // The menu is teleported to the body, so it is read from the document.
  function menuLabels(): string[] {
    return Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.querySelector('.ecm__label')?.textContent ?? '')
  }

  function menuIds(): (string | undefined)[] {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).map((el) => el.dataset.id)
  }

  function deleteButton(wrapper: ReturnType<typeof mount>) {
    return wrapper.findAll('.dbs__foot button').find((b) => b.text() === '刪除類型 Delete type')
  }

  it('opens the type menu from a right click, with the shared items in order and delete last', async () => {
    const { wrapper } = await setup('/db/t-char')
    wrapper.findAll('nav li')[0].trigger('contextmenu', { clientX: 40, clientY: 60 })
    await flushPromises()
    expect(menuIds()).toEqual(['newEntry', 'copyHandle', 'slots', 'switchView', 'rename', 'move', 'delete'])
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(3)
    expect(menuLabels()).toContain('刪除 Delete')
  })

  it('keeps delete for a group type seen from a project as a disabled item', async () => {
    const { wrapper } = await setup('/db/t-char')
    wrapper.findAll('nav li')[1].trigger('contextmenu', { clientX: 40, clientY: 60 })
    await flushPromises()
    expect(menuIds()).toEqual(['newEntry', 'copyHandle', 'slots', 'switchView', 'rename', 'move', 'delete'])
    const remove = document.querySelector<HTMLElement>('[data-id="delete"]')!
    expect(remove.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(remove.getAttribute('aria-describedby')!)?.textContent).toContain('群組類型不能在專案中刪除')
  })

  it('disables New entry on the event type with the timeline reason and keeps delete out of that item', async () => {
    const events: EffectiveType = {
      entryType: { id: 't-event', name: '事件', color: 'entity-event', shape: 'square', sort: 2, systemKey: 'event', undeletable: true },
      source: 'own',
    }
    const { wrapper } = await setup('/db/t-char', 'project', {}, [characters, factions, events])
    wrapper.findAll('nav li')[0].trigger('contextmenu', { clientX: 40, clientY: 60 })
    await flushPromises()
    const create = document.querySelector<HTMLElement>('[data-id="newEntry"]')!
    expect(create.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(create.getAttribute('aria-describedby')!)?.textContent).toContain('事件請在時間軸新增')
    expect(document.querySelector('[data-id="delete"]')?.getAttribute('aria-disabled')).toBe('true')
  })

  it('opens the same menu from the keyboard with Shift+F10 or the ContextMenu key', async () => {
    const { wrapper } = await setup('/db/t-char')
    wrapper.findAll('nav li')[0].trigger('keydown', { key: 'F10', shiftKey: true })
    await flushPromises()
    expect(menuIds()).toHaveLength(7)
    document.querySelector('[role="menu"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    wrapper.findAll('nav li')[1].trigger('keydown', { key: 'ContextMenu' })
    await flushPromises()
    expect(menuIds()).toHaveLength(7)
    expect(document.activeElement?.textContent?.trim()).toBe('新增條目 New entry')
  })

  it('lists the same items in order for an own type in a group window', async () => {
    const { wrapper } = await setup('/group/db/t-char', 'group')
    wrapper.findAll('nav li')[0].trigger('contextmenu')
    await flushPromises()
    expect(menuIds()).toEqual(['newEntry', 'copyHandle', 'slots', 'switchView', 'rename', 'move', 'delete'])
  })

  it('always shows the Delete button and dims it with a reason for a group type', async () => {
    const { wrapper } = await setup('/db/t-char')
    expect(deleteButton(wrapper)).toBeDefined()
    const { wrapper: group } = await setup('/db/t-fac')
    const off = deleteButton(group)!
    expect(off.attributes('aria-disabled')).toBe('true')
    expect(off.classes()).toContain('dbs__danger--off')
  })

  it('refuses the Delete button with a status-bar message while entries remain', async () => {
    const { wrapper } = await setup('/db/t-char')
    await deleteButton(wrapper)?.trigger('click')
    await flushPromises()
    expect(useConfirmStore().request).toBeNull()
    expect(useToastStore().current?.text).toContain('24')
    expect(deleteType).not.toHaveBeenCalled()
  })

  it('deletes an empty open type after confirm and moves to the first remaining type', async () => {
    const { wrapper, router, db } = await setup('/db/t-char')
    db.counts = { 't-char': 0, 't-fac': 6 }
    vi.mocked(deleteType).mockResolvedValue(undefined)
    await deleteButton(wrapper)?.trigger('click')
    await flushPromises()
    const confirm = useConfirmStore()
    expect(confirm.request?.danger).toBe(true)
    confirm.answer(true)
    await flushPromises()
    expect(deleteType).toHaveBeenCalledWith('t-char')
    expect(router.currentRoute.value.path).toBe('/db/t-fac')
  })

  it('shows an Unknown type item with the orphan count only while entries have no type', async () => {
    const { wrapper } = await setup()
    expect(wrapper.find('a[href="/db/unknown-type"]').exists()).toBe(false)
    useTypeHealthStore().health = { missingTypeEntries: [{ entryId: 'e1', name: 'Harbor', typeId: 'gone' }], total: 3 }
    await flushPromises()
    const link = wrapper.find('a[href="/db/unknown-type"]')
    expect(link.text()).toContain('未知類型')
    expect(link.text()).toContain('3')
  })
})

describe('TypeSidebar event type pin', () => {
  const eventType: EffectiveType = {
    entryType: { id: 't-event', name: '事件', color: 'entity-item', shape: 'diamond', sort: 2, systemKey: 'event', undeletable: true },
    source: 'group',
  }

  function names(wrapper: ReturnType<typeof mount>) {
    return wrapper.findAll('nav a .nl-item__name').map((n) => n.text())
  }

  function items(wrapper: ReturnType<typeof mount>) {
    return wrapper.findAll('nav li')
  }

  it('pins the event type above the other types and keeps their order', async () => {
    const { wrapper } = await setup('/db/t-char', 'project', {}, [characters, factions, eventType])
    expect(names(wrapper)).toEqual(['事件 Event', '角色', '勢力'])
    expect(wrapper.findAll('nav a').map((a) => a.attributes('href'))).toEqual(['/db/t-event', '/db/t-char', '/db/t-fac'])
  })

  it('draws the divider only on the first type after the pinned event type', async () => {
    const { wrapper } = await setup('/db/t-char', 'project', {}, [factions, eventType, characters])
    const divided = items(wrapper).map((li) => li.classes('dbs__item--divided'))
    expect(divided).toEqual([false, true, false])
  })

  it('draws no divider when the event type is the only type', async () => {
    const { wrapper } = await setup('/db/t-event', 'project', {}, [eventType])
    expect(items(wrapper).map((li) => li.classes('dbs__item--divided'))).toEqual([false])
  })

  it('draws no divider when there is no event type', async () => {
    const { wrapper } = await setup()
    expect(items(wrapper).some((li) => li.classes('dbs__item--divided'))).toBe(false)
  })

  it('shows the user name of a renamed event type', async () => {
    const renamed = { ...eventType, entryType: { ...eventType.entryType, name: '時間線事件' } }
    const { wrapper } = await setup('/db/t-char', 'project', {}, [renamed, characters])
    expect(names(wrapper)).toEqual(['時間線事件', '角色'])
  })

  it('keeps the route, the current page and the menu on the pinned event type', async () => {
    const { wrapper } = await setup('/db/t-event', 'project', {}, [characters, eventType])
    expect(row(wrapper, 0).attributes('aria-current')).toBe('page')
    expect(row(wrapper, 0).attributes('href')).toBe('/db/t-event')
  })

  it('styles the divider with the border token and a spacing token', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/TypeSidebar.vue'), 'utf8')
    const rule = sfc.slice(sfc.indexOf('.dbs__item--divided'), sfc.indexOf('}', sfc.indexOf('.dbs__item--divided')))
    expect(rule).toContain('border-top: 1px solid var(--border)')
    expect(rule).toMatch(/var\(--space-\d+\)/)
  })
})
