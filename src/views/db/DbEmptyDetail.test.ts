import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { listTypes } from '@/api/world'
import { getTypeCounts } from '@/api/summary'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import DbEmptyDetail from './DbEmptyDetail.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const stub = { render: () => null }

async function mountWith(props: Record<string, unknown>, kind: 'project' | 'group' = 'project') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db', component: stub },
      { path: '/db/:typeId', component: stub },
      { path: '/group/db', component: stub },
      { path: '/group/db/:typeId', component: stub },
    ],
  })
  const start = kind === 'group' ? '/group/db' : '/db'
  await router.push(start)
  await router.isReady()
  const wrapper = mount(DbEmptyDetail, { props, global: { plugins: [pinia, router] } })
  return { wrapper, router, db: useDbStore() }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listTypes).mockResolvedValue([])
  vi.mocked(getTypeCounts).mockResolvedValue([])
})

describe('DbEmptyDetail', () => {
  it('shows the default message without a new-type action', async () => {
    const { wrapper } = await mountWith({})
    expect(wrapper.text()).toContain('選擇左側條目，或按「新增條目」')
    expect(wrapper.find('a').exists()).toBe(false)
  })

  it('shows a custom message with a link to the new-type page when asked', async () => {
    const { wrapper } = await mountWith({ message: '尚無類型。請先新增類型。', showNewType: true })
    expect(wrapper.text()).toContain('尚無類型。請先新增類型。')
    const link = wrapper.find('a')
    expect(link.text()).toContain('新增類型 New type')
    expect(link.attributes('href')).toBe('/db/new-type')
  })

  it('links to the new-type page under the group prefix in a group session', async () => {
    const { wrapper } = await mountWith({ showNewType: true }, 'group')
    expect(wrapper.find('a').attributes('href')).toBe('/group/db/new-type')
  })
})
