import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getTypeHealth, type TypeHealth } from '@/api/world'
import { useSessionStore } from '@/stores/session'
import DbUnknownTypeView from './DbUnknownTypeView.vue'

vi.mock('@/api/world')
vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { run } = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('@/composables/useEntryMenu', () => ({ useEntryMenu: () => ({ run }) }))

const stub = { render: () => null }

const health: TypeHealth = {
  missingTypeEntries: [
    { entryId: 'e1', name: 'Harbor', typeId: 'gone' },
    { entryId: 'e2', name: '', typeId: 'gone' },
  ],
  total: 52,
}

async function mountView(result: TypeHealth = health) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  vi.mocked(getTypeHealth).mockResolvedValue(result)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/unknown-type', component: DbUnknownTypeView },
      { path: '/db/:typeId/:entryId', component: stub },
    ],
  })
  await router.push('/db/unknown-type')
  await router.isReady()
  const view = mount(DbUnknownTypeView, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return { view }
}

beforeEach(() => {
  vi.resetAllMocks()
  run.mockReset()
})

describe('DbUnknownTypeView', () => {
  it('loads the orphan list and links each entry to its own page', async () => {
    const { view } = await mountView()
    expect(getTypeHealth).toHaveBeenCalled()
    const links = view.findAll('a')
    expect(links).toHaveLength(2)
    expect(links[0]!.attributes('href')).toBe('/db/gone/e1')
    expect(links[1]!.text()).toContain('未命名')
  })

  it('says how many are listed out of the total', async () => {
    const { view } = await mountView()
    expect(view.text()).toContain('52')
    expect(view.text()).toContain('2')
  })

  it('deletes through the entry menu delete and then refreshes', async () => {
    const { view } = await mountView()
    vi.mocked(getTypeHealth).mockClear()
    await view.findAll('button')[0]!.trigger('click')
    await flushPromises()
    expect(run).toHaveBeenCalledWith('delete', { id: 'e1', typeId: 'gone', handle: '', name: 'Harbor', source: 'own' })
    expect(getTypeHealth).toHaveBeenCalledTimes(1)
  })

  it('shows an empty message when nothing is left', async () => {
    const { view } = await mountView({ missingTypeEntries: [], total: 0 })
    expect(view.text()).toContain('沒有需要處理的條目')
  })
})
