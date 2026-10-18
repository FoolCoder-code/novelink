import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listRegistryProjects } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import SidebarFoot from './SidebarFoot.vue'

vi.mock('@/api/registry')
vi.mock('@/api/session')

const projectInfo: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'attached',
  groupId: 'g1',
  groupFolder: '/g/world',
}

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
})

beforeEach(async () => {
  setActivePinia(createPinia())
  vi.mocked(listRegistryProjects).mockResolvedValue([])
  await router.push('/db')
})

function mountFoot(info: SessionInfo | null) {
  useSessionStore().info = info
  return mount(SidebarFoot, { global: { plugins: [router] } })
}

describe('SidebarFoot', () => {
  it('puts the version switch directly above the project button', async () => {
    const wrapper = mountFoot(projectInfo)
    await flushPromises()
    const children = Array.from((wrapper.element as HTMLElement).children)
    expect(children[0].classList).toContain('vs')
    expect(children[1].tagName).toBe('A')
    expect(children[1].getAttribute('href')).toBe('/projects')
    expect(children[1].textContent?.trim()).toBe('專案 Projects')
  })

  it('keeps the project button without a switch when the project has no group', async () => {
    const wrapper = mountFoot({ ...projectInfo, groupStatus: 'none', groupId: null, groupFolder: null })
    await flushPromises()
    expect(wrapper.find('.vs').exists()).toBe(false)
    expect(wrapper.find('a[href="/projects"]').exists()).toBe(true)
  })
})
