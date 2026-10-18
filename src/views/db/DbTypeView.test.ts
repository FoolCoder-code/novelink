import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { h } from 'vue'
import { listEntrySummaries } from '@/api/summary'
import { listSlots, type EffectiveType } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import DbEmptyDetail from './DbEmptyDetail.vue'
import DbTypeView from './DbTypeView.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const entryView = { render: () => h('p', { class: 'entry-view' }, 'ENTRY_VIEW') }
const Root = { render: () => h(RouterView) }

async function mountAt(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  useDbStore().types = [characters]
  vi.mocked(listSlots).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([])
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/db/:typeId',
        component: DbTypeView,
        children: [
          { path: '', component: DbEmptyDetail },
          { path: ':entryId', component: entryView },
        ],
      },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(Root, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('DbTypeView', () => {
  it('shows the entry list beside the detail area', async () => {
    const { wrapper } = await mountAt('/db/t-char')
    expect(wrapper.find('h1').text()).toBe('角色')
    expect(wrapper.find('.dbt__detail').exists()).toBe(true)
  })

  it('shows the empty detail when no entry is selected', async () => {
    const { wrapper } = await mountAt('/db/t-char')
    expect(wrapper.find('.dbt__detail').text()).toContain('選擇左側條目，或按「新增條目」')
  })

  it('renders the entry view in the detail area for an entry route', async () => {
    const { wrapper } = await mountAt('/db/t-char/e1')
    expect(wrapper.find('.dbt__detail .entry-view').text()).toBe('ENTRY_VIEW')
  })
})
