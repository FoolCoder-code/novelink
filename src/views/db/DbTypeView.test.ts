import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { h } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

const linMo = { id: 'e1', typeId: 't-char', handle: 'lin', handleConflict: false, source: 'own' as const, name: '林默', listValues: [], mentionCount: 0, createdAt: 0, updatedAt: 0 }

async function mountAt(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  useDbStore().types = [characters]
  vi.mocked(listSlots).mockResolvedValue([])
  vi.mocked(listEntrySummaries).mockResolvedValue([linMo])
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
  const wrapper = mount(Root, { global: { plugins: [pinia, router] }, attachTo: document.body })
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

describe('DbTypeView single pane', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/views/db/DbTypeView.vue'), 'utf8')

  it('shows the list or the open entry, not both, when the library is narrow', () => {
    expect(source).toMatch(/\.dbt \{[^}]*container:\s*dbt \/ inline-size/)
    const narrow = source.slice(source.indexOf('@container dbt (max-width: 731px)'))
    expect(narrow).toMatch(/\.dbt--entry \.el \{[^}]*display:\s*none/)
    expect(narrow).toMatch(/\.dbt:not\(\.dbt--entry\) \.dbt__detail \{[^}]*display:\s*none/)
  })

  it('offers a way back to the list only on an entry route', async () => {
    const onType = await mountAt('/db/t-char')
    expect(onType.wrapper.find('.dbt__back').exists()).toBe(false)
    onType.wrapper.unmount()
    const onEntry = await mountAt('/db/t-char/e1')
    const back = onEntry.wrapper.find('a.dbt__back')
    expect(back.attributes('href')).toBe('/db/t-char')
    expect(back.text()).toContain('返回')
    expect(back.text()).not.toContain('列表')
    onEntry.wrapper.unmount()
  })

  // jsdom has no container queries; this stylesheet stands in for the narrow rules.
  function narrow() {
    const style = document.createElement('style')
    style.textContent = '.dbt--entry .el { display: none } .dbt:not(.dbt--entry) .dbt__detail { display: none }'
    document.head.append(style)
    return () => style.remove()
  }

  it('keeps the focus where it is when both panes show', async () => {
    const { wrapper, router } = await mountAt('/db/t-char')
    const row = wrapper.find<HTMLElement>('a[href="/db/t-char/e1"]').element
    row.focus()
    await router.push('/db/t-char/e1')
    await flushPromises()
    expect(document.activeElement).toBe(row)
    wrapper.unmount()
  })

  it('moves the focus to the way back when an entry opens, and to its row on return', async () => {
    const restore = narrow()
    const { wrapper, router } = await mountAt('/db/t-char')
    await router.push('/db/t-char/e1')
    await flushPromises()
    expect(document.activeElement?.classList.contains('dbt__back')).toBe(true)
    await router.push('/db/t-char')
    await flushPromises()
    expect(document.activeElement?.getAttribute('href')).toBe('/db/t-char/e1')
    wrapper.unmount()
    restore()
  })
})
