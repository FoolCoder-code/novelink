import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { getEntryNames, getTypeCounts } from '@/api/summary'
import { getEntry, listEntryAliases, listTypes, type EffectiveAlias, type EffectiveEntry, type EffectiveType } from '@/api/world'
import { listRelationEnds, listRelationKinds, listSharedAliases } from '@/api/timeline'
import HandleField from '@/components/db/entry/HandleField.vue'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import DbRelationsView from './DbRelationsView.vue'
import DbEntryLayout from './DbEntryLayout.vue'
import viewSource from './DbRelationsView.vue?raw'

vi.mock('@/api/save')
vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))
vi.mock('@/components/db/entry/EntryHeader.vue', async () => {
  const { defineComponent, h: create } = await import('vue')
  return {
    default: defineComponent({
      props: ['entryName', 'typeName', 'tab', 'handle', 'handleConflict', 'showSave'],
      setup(props) {
        return () =>
          create('div', {
            class: 'header-stub',
            'data-name': props.entryName,
            'data-type': props.typeName,
            'data-tab': props.tab,
            'data-handle': props.handle,
            'data-conflict': String(props.handleConflict),
            'data-show-save': String(props.showSave),
          })
      },
    }),
  }
})

const characterType: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const aliases: EffectiveAlias[] = [
  { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
  { id: 'a2', text: '默', isPrimary: false, key: null, origin: 'own' },
]

const stub: Component = { render: () => h('div') }

function entryOf(id: string, extra: Partial<EffectiveEntry> = {}): EffectiveEntry {
  return { id, typeId: 't-char', handle: 'Test', name: 'Test', handleSync: false, source: 'own', createdAt: 1, updatedAt: 1, ...extra }
}

async function mountView(path = '/db/t-char/e1/relations') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      {
        path: '/db/:typeId/:entryId',
        component: DbEntryLayout,
        children: [{ path: 'relations', component: DbRelationsView, meta: { entryTab: 'relations' } }],
      },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, router, db: useDbStore(), toast: useToastStore() }
}

function header(wrapper: ReturnType<typeof mount>) {
  return wrapper.find('.header-stub')
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listTypes).mockResolvedValue([characterType])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(getEntry).mockImplementation((id) => Promise.resolve(entryOf(id)))
  vi.mocked(listEntryAliases).mockResolvedValue(aliases)
  vi.mocked(listRelationEnds).mockResolvedValue([])
  vi.mocked(listRelationKinds).mockResolvedValue([])
  vi.mocked(listSharedAliases).mockResolvedValue([])
  vi.mocked(getEntryNames).mockResolvedValue([])
})

describe('DbRelationsView header', () => {
  it('mounts the header on the relations tab with the entry name and handle', async () => {
    const { wrapper } = await mountView()
    expect(header(wrapper).attributes('data-name')).toBe('Test')
    expect(header(wrapper).attributes('data-type')).toBe('角色')
    expect(header(wrapper).attributes('data-tab')).toBe('relations')
    expect(header(wrapper).attributes('data-handle')).toBe('Test')
  })

  it('falls back to the primary alias in the header when the name is empty', async () => {
    vi.mocked(getEntry).mockImplementation((id) => Promise.resolve(entryOf(id, { name: '' })))
    const { wrapper } = await mountView()
    expect(header(wrapper).attributes('data-name')).toBe('林默')
  })

  it('passes the handle conflict from the db summaries', async () => {
    const { wrapper, db } = await mountView()
    db.summaries = [{ id: 'e1', typeId: 't-char', handle: 'Test', handleConflict: true, source: 'own', name: '林默', listValues: [], mentionCount: 0, createdAt: 1, updatedAt: 1 }]
    await flushPromises()
    expect(header(wrapper).attributes('data-conflict')).toBe('true')
  })

  it('loads the relations tab without an error toast', async () => {
    const { toast } = await mountView()
    expect(toast.current).toBeFalsy()
  })

  it('does not render the handle field on the relations tab', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findComponent(HandleField).exists()).toBe(false)
    const switches = wrapper.findAll('[role="switch"]')
    expect(switches.every((s) => s.element.closest('tfoot.rt__add') !== null)).toBe(true)
  })

  it('has no save button on the page', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.nl-btn--primary').exists()).toBe(false)
  })

})

describe('DbRelationsView changes', () => {
  it('refreshes the db store after a relation change', async () => {
    const { wrapper, db } = await mountView()
    const refresh = vi.spyOn(db, 'refresh').mockResolvedValue()
    wrapper.findComponent(RelationsTable).vm.$emit('changed')
    await flushPromises()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('swallows a failed refresh', async () => {
    const { wrapper, db } = await mountView()
    vi.spyOn(db, 'refresh').mockRejectedValue(new Error('x'))
    wrapper.findComponent(RelationsTable).vm.$emit('changed')
    await flushPromises()
    expect(wrapper.find('.header-stub').exists()).toBe(true)
  })
})

describe('DbRelationsView states', () => {
  it('shows a not-found state with a link back to the type', async () => {
    vi.mocked(getEntry).mockRejectedValue({ code: 'notFound', message: 'x' })
    const { wrapper } = await mountView()
    expect(wrapper.text()).toContain('找不到此條目')
    expect(wrapper.find('a').attributes('href')).toBe('/db/t-char')
  })

  it('pushes a toast when loading fails for another reason', async () => {
    vi.mocked(getEntry).mockRejectedValue({ code: 'sqlite', message: 'locked' })
    const { wrapper, toast } = await mountView()
    expect(toast.current).toMatchObject({ text: 'locked', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})

describe('DbRelationsView entry switch', () => {
  it('loads the next entry', async () => {
    const { router, wrapper } = await mountView()
    await router.push('/db/t-char/e2/relations')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e2')
    expect(header(wrapper).attributes('data-tab')).toBe('relations')
  })
})

describe('DbRelationsView layout', () => {
  it('lets the relations tab fill the page width without a max-width cap', () => {
    expect(viewSource).toMatch(/\.dr\s*\{[^}]*width:\s*100%/)
    expect(viewSource).not.toMatch(/max-width/)
  })
})

describe('DbRelationsView inheritance', () => {
  it('offers the inherit control only for a group entry in the project', async () => {
    vi.mocked(getEntry).mockImplementation((id) => Promise.resolve(entryOf(id, { source: 'group' })))
    const { wrapper } = await mountView()
    expect(wrapper.find('.rt__inherit').exists()).toBe(true)
  })

  it('shows no inherit control for an own entry', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.rt__inherit').exists()).toBe(false)
  })
})
