import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listRegistryGroups, listRegistryProjects, type GroupRecord, type ProjectRecord } from '@/api/registry'
import { useSessionStore } from '@/stores/session'
import ProjectsView from './ProjectsView.vue'

vi.mock('@/api/registry')
vi.mock('@/api/session')
vi.mock('@/api/dialog')
vi.mock('@/components/projects/NewProjectDialog.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'NewProjectDialogStub',
      props: { open: Boolean, groups: { type: Array, default: () => [] } },
      emits: ['close', 'created'],
      setup(props, { emit }) {
        return () =>
          props.open
            ? h('div', { role: 'dialog' }, [h('button', { type: 'button', onClick: () => emit('created', 'group') }, 'stub-created')])
            : null
      },
    }),
  }
})

const now = Date.now()

function project(over: Partial<ProjectRecord> & Pick<ProjectRecord, 'id' | 'name'>): ProjectRecord {
  return {
    path: `/p/${over.id}`,
    groupId: null,
    archived: false,
    lastOpened: now - 1000,
    wordCount: 1000,
    entryCount: 3,
    missing: false,
    ...over,
  }
}

const groups: GroupRecord[] = [
  { id: 'g1', path: '/g/world', name: '灰港宇宙', lastOpened: now, projectCount: 2, missing: false },
]

const projects: ProjectRecord[] = [
  project({ id: 'p1', name: '灰港之夜', groupId: 'g1', lastOpened: now - 3000 }),
  project({ id: 'p2', name: '潮間帶', groupId: 'g1', lastOpened: now - 1000 }),
  project({ id: 'p3', name: '鐘樓遺事', lastOpened: now - 2000 }),
  project({ id: 'p4', name: '封存的稿', archived: true, lastOpened: now - 4000 }),
]

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: ['/overview', '/group/overview', '/group/db', '/group/timeline', '/group/settings', '/projects'].map(
      (path) => ({ path, component: { render: () => null } }),
    ),
  })
}

async function mountView(seed: ProjectRecord[] = projects, seedGroups: GroupRecord[] = groups) {
  vi.mocked(listRegistryProjects).mockResolvedValue(seed)
  vi.mocked(listRegistryGroups).mockResolvedValue(seedGroups)
  const router = makeRouter()
  await router.push('/projects')
  const wrapper = mount(ProjectsView, { global: { plugins: [createPinia(), router] } })
  await flushPromises()
  return { wrapper, router }
}

function names(wrapper: VueWrapper): string[] {
  return wrapper.findAll('.pc__open, .pc__name').map((el) => el.text())
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('ProjectsView layout', () => {
  it('loads the registry on mount and renders group and ungrouped sections with counts', async () => {
    const { wrapper } = await mountView()
    expect(listRegistryProjects).toHaveBeenCalled()
    expect(wrapper.get('h1').text()).toBe('專案 Projects')
    expect(wrapper.get('section[aria-label="灰港宇宙"] h2').text()).toBe('灰港宇宙')
    expect(wrapper.get('section[aria-label="灰港宇宙"]').text()).toContain('2 專案')
    expect(wrapper.get('[aria-labelledby="pv-ungrouped"]').text()).toContain('1 專案')
  })

  it('keeps the archived section collapsed until expanded', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('#pv-archived').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('封存的稿')
    await wrapper.get('button[aria-controls="pv-archived"]').trigger('click')
    expect(wrapper.get('#pv-archived').text()).toContain('封存的稿')
  })

  it('filters by name case-insensitively', async () => {
    const { wrapper } = await mountView([project({ id: 'a', name: 'Alpha Night' }), project({ id: 'b', name: 'Beta' })])
    await wrapper.get('input[aria-label="搜尋專案"]').setValue('ALPHA')
    expect(names(wrapper)).toEqual(['Alpha Night'])
  })

  it('sorts by name when the sort control changes', async () => {
    const { wrapper } = await mountView([
      project({ id: 'a', name: '潮間帶', lastOpened: now - 5000 }),
      project({ id: 'b', name: '鐘樓遺事', lastOpened: now - 1000 }),
    ])
    expect(names(wrapper)).toEqual(['鐘樓遺事', '潮間帶'])
    await wrapper.findAll('.nl-vb__menu')[1].trigger('click')
    expect(wrapper.findAll('.nl-vb__menu')[1].text()).toBe('排序：名稱')
    expect(names(wrapper)).toEqual(['潮間帶', '鐘樓遺事'])
  })

  it('shows a flat list when grouping is off', async () => {
    const { wrapper } = await mountView()
    await wrapper.findAll('.nl-vb__menu')[0].trigger('click')
    expect(wrapper.findAll('.nl-vb__menu')[0].text()).toBe('分組：無')
    expect(wrapper.find('[aria-label="灰港宇宙"]').exists()).toBe(false)
    expect(wrapper.find('[aria-labelledby="pv-ungrouped"]').exists()).toBe(false)
    expect(names(wrapper)).toContain('潮間帶')
  })

  it('shows the empty state when there are no projects', async () => {
    const { wrapper } = await mountView([], [])
    expect(wrapper.text()).toContain('尚無專案')
  })

  it('renders exactly one primary button', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(1)
  })

  it('opens the new project dialog from the New button', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    await wrapper.get('.nl-btn--primary').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })

  it('marks the project matching the open session as current', async () => {
    const { wrapper } = await mountView()
    useSessionStore().info = { kind: 'project', path: '/p/p2', id: 'p2', name: '潮間帶', groupStatus: 'none' }
    await flushPromises()
    const tags = wrapper.findAll('.pc__current')
    expect(tags).toHaveLength(1)
    expect(tags[0].element.closest('article')?.textContent).toContain('潮間帶')
  })
})
