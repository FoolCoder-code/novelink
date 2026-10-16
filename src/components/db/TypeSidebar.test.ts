import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getTypeCounts } from '@/api/summary'
import { listTypes, type EffectiveType } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import NewTypeDialog from './NewTypeDialog.vue'
import TypeSidebar from './TypeSidebar.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0 },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1 },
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
      { path: '/group/db', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/slots', component: stub },
    ],
  })
}

async function setup(path = '/db/t-char', kind: 'project' | 'group' = 'project') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const db = useDbStore()
  db.types = [characters, factions]
  db.counts = { 't-char': 24, 't-fac': 6 }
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
    expect(wrapper.findAll('nav a').map((a) => a.text())).toEqual(['角色24', '勢力↓6'])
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

  it('marks a group type with the group marker', async () => {
    const { wrapper } = await setup()
    const marker = row(wrapper, 1).find('[aria-label="群組類型 Group type"]')
    expect(marker.text()).toBe('↓')
    expect(row(wrapper, 0).find('[aria-label="群組類型 Group type"]').exists()).toBe(false)
  })

  it('links rows to the project DB prefix', async () => {
    const { wrapper } = await setup()
    expect(row(wrapper, 0).attributes('href')).toBe('/db/t-char')
  })

  it('links rows to the group DB prefix in a group session', async () => {
    const { wrapper } = await setup('/group/db/t-char', 'group')
    expect(row(wrapper, 0).attributes('href')).toBe('/group/db/t-char')
  })

  it('links the slots page for the selected type', async () => {
    const { wrapper } = await setup('/db/t-char')
    const slots = wrapper.findAll('a').find((a) => a.text().includes('欄位設計'))
    expect(slots?.attributes('href')).toBe('/db/t-char/slots')
  })

  it('disables the slots action when no type is selected', async () => {
    const { wrapper } = await setup('/db')
    const slots = wrapper.findAll('button').find((b) => b.text().includes('欄位設計'))
    expect(slots?.attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('a').some((a) => a.text().includes('欄位設計'))).toBe(false)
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
})
