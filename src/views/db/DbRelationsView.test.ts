import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { saveEntry, type EntrySaved } from '@/api/save'
import { getEntryNames, getTypeCounts } from '@/api/summary'
import { getEntry, listEntryAliases, listTypes, type EffectiveAlias, type EffectiveType } from '@/api/world'
import { listAliasOptions, listRelationsForEntry } from '@/api/timeline'
import AliasEditor from '@/components/db/entry/AliasEditor.vue'
import AliasPreview from '@/components/db/entry/AliasPreview.vue'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import DbRelationsView from './DbRelationsView.vue'

vi.mock('@/api/save')
vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))
vi.mock('@/components/db/entry/EntryHeader.vue', async () => {
  const { defineComponent, h: create } = await import('vue')
  return {
    default: defineComponent({
      props: ['typeId', 'entryId', 'entryName', 'typeName', 'typeShape', 'typeColor', 'source', 'tab', 'canSave', 'saving'],
      emits: ['save'],
      setup(props, { emit }) {
        return () =>
          create('div', { class: 'header-stub', 'data-name': props.entryName, 'data-type': props.typeName, 'data-tab': props.tab, 'data-can-save': String(props.canSave) }, [
            create('button', { type: 'button', class: 'header-save', onClick: () => emit('save') }, '儲存 Save'),
          ])
      },
    }),
  }
})

const characterType: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0 },
  source: 'own',
}

const aliases: EffectiveAlias[] = [
  { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
  { id: 'a2', text: '默', isPrimary: false, key: null, origin: 'own' },
]

const stub: Component = { render: () => h('div') }

function entryOf(id: string) {
  return { id, typeId: 't-char', handle: id, source: 'own' as const, createdAt: 1, updatedAt: 1 }
}

async function mountView(path = '/db/t-char/e1/relations') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId/:entryId/relations', component: DbRelationsView },
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, router, dirty: useDirtyStore() }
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
  vi.mocked(listRelationsForEntry).mockResolvedValue([])
  vi.mocked(listAliasOptions).mockResolvedValue([])
  vi.mocked(getEntryNames).mockResolvedValue([])
})

describe('DbRelationsView header', () => {
  it('mounts the header on the relations tab with the primary alias as its name', async () => {
    const { wrapper } = await mountView()
    expect(header(wrapper).attributes('data-name')).toBe('林默')
    expect(header(wrapper).attributes('data-type')).toBe('角色')
    expect(header(wrapper).attributes('data-tab')).toBe('relations')
    expect(header(wrapper).attributes('data-can-save')).toBe('false')
  })

  it('renders the alias editor, relations table and citation preview', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findComponent(AliasEditor).exists()).toBe(true)
    expect(wrapper.findComponent(RelationsTable).exists()).toBe(true)
    expect(wrapper.findComponent(AliasPreview).exists()).toBe(true)
  })

  it('enables save after an alias edit and saves through the header', async () => {
    const returned: EffectiveAlias[] = [
      { id: 'a1', text: '林默默', isPrimary: true, key: null, origin: 'own' },
      { id: 'a2', text: '默', isPrimary: false, key: null, origin: 'own' },
    ]
    vi.mocked(saveEntry).mockResolvedValue({
      entry: entryOf('e1'),
      values: [],
      aliases: returned,
    } as EntrySaved)
    const { wrapper } = await mountView()
    await wrapper.find('input[aria-label="別名 Alias"]').setValue('林默默')
    expect(header(wrapper).attributes('data-can-save')).toBe('true')

    await wrapper.find('.header-save').trigger('click')
    await flushPromises()

    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默默', isPrimary: true },
        { id: 'a2', text: '默', isPrimary: false },
      ],
    })
    expect(header(wrapper).attributes('data-name')).toBe('林默默')
    expect(header(wrapper).attributes('data-can-save')).toBe('false')
  })

  it('keeps save disabled while the alias draft is invalid', async () => {
    const { wrapper } = await mountView()
    await wrapper.find('input[aria-label="別名 Alias"]').setValue('')
    expect(header(wrapper).attributes('data-can-save')).toBe('false')
  })
})

describe('DbRelationsView states', () => {
  it('shows a not-found state with a link back to the type', async () => {
    vi.mocked(getEntry).mockRejectedValue({ code: 'notFound', message: 'x' })
    const { wrapper } = await mountView()
    expect(wrapper.text()).toContain('找不到這個條目')
    expect(wrapper.find('a').attributes('href')).toBe('/db/t-char')
    expect(wrapper.findComponent(AliasEditor).exists()).toBe(false)
  })

  it('shows a generic error when loading fails for another reason', async () => {
    vi.mocked(getEntry).mockRejectedValue({ code: 'sqlite', message: 'locked' })
    const { wrapper } = await mountView()
    expect(wrapper.find('[role="alert"]').text()).toBe('操作失敗，請再試一次')
  })

  it('reloads the preview when a relation changes', async () => {
    const { wrapper } = await mountView()
    expect(listAliasOptions).toHaveBeenCalledTimes(1)
    wrapper.findComponent(RelationsTable).vm.$emit('changed')
    await flushPromises()
    expect(listAliasOptions).toHaveBeenCalledTimes(2)
  })
})

describe('DbRelationsView entry switch', () => {
  it('loads the next entry directly when the draft is clean', async () => {
    const { router, wrapper } = await mountView()
    await router.push('/db/t-char/e2/relations')
    await flushPromises()
    expect(getEntry).toHaveBeenLastCalledWith('e2')
    expect(header(wrapper).attributes('data-tab')).toBe('relations')
  })

  it('asks before leaving a dirty draft and discards on confirm', async () => {
    const { router, wrapper, dirty } = await mountView()
    await wrapper.find('input[aria-label="別名 Alias"]').setValue('林默默')
    const nav = router.push('/db/t-char/e2/relations')
    await flushPromises()
    expect(dirty.confirmOpen).toBe(true)
    dirty.answer('discard')
    await nav
    await flushPromises()
    expect(router.currentRoute.value.params.entryId).toBe('e2')
    expect(getEntry).toHaveBeenLastCalledWith('e2')
  })

  it('stays on the current entry when the user cancels', async () => {
    const { router, wrapper, dirty } = await mountView()
    await wrapper.find('input[aria-label="別名 Alias"]').setValue('林默默')
    const nav = router.push('/db/t-char/e2/relations')
    await flushPromises()
    dirty.answer('cancel')
    await nav
    await flushPromises()
    expect(router.currentRoute.value.params.entryId).toBe('e1')
    expect(getEntry).not.toHaveBeenCalledWith('e2')
  })
})
