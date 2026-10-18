import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { h } from 'vue'
import { getTypeCounts } from '@/api/summary'
import { listTypes, type EffectiveType } from '@/api/world'
import { useDbStore } from '@/stores/db'
import DbLayout from './DbLayout.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const child = { render: () => h('p', { class: 'child' }, 'CHILD_VIEW') }
const Root = { render: () => h(RouterView) }

async function mountAt(path: string, pinia = createPinia()) {
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/db', component: DbLayout, children: [{ path: ':typeId', component: child }] }],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(Root, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  document.body.innerHTML = '<aside id="shell-sidebar"></aside>'
  vi.resetAllMocks()
  vi.mocked(listTypes).mockResolvedValue([])
  vi.mocked(getTypeCounts).mockResolvedValue([])
})

describe('DbLayout', () => {
  it('loads types and counts when it mounts', async () => {
    await mountAt('/db/t-char')
    expect(listTypes).toHaveBeenCalledTimes(1)
    expect(getTypeCounts).toHaveBeenCalledTimes(1)
  })

  it('does not reload a scope that the version switch already loaded', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const type: EffectiveType = {
      entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
      source: 'own',
    }
    vi.mocked(listTypes).mockResolvedValue([type])
    await useDbStore().reloadScope()
    await mountAt('/db/t-char', pinia)
    expect(listTypes).toHaveBeenCalledTimes(1)
    expect(getTypeCounts).toHaveBeenCalledTimes(1)
  })

  it('loads counts after a plain type load, as the first-type redirect does', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    vi.mocked(listTypes).mockResolvedValue([])
    await useDbStore().loadTypes()
    await mountAt('/db/t-char', pinia)
    expect(getTypeCounts).toHaveBeenCalledTimes(1)
  })

  it('takes a fresh scope once, so a later mount reloads it', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    await useDbStore().reloadScope()
    await mountAt('/db/t-char', pinia)
    await mountAt('/db/t-char', pinia)
    expect(listTypes).toHaveBeenCalledTimes(2)
    expect(getTypeCounts).toHaveBeenCalledTimes(2)
  })

  it('teleports the type sidebar into the shell sidebar', async () => {
    const { wrapper } = await mountAt('/db/t-char')
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(document.querySelector('#shell-sidebar h2')?.textContent).toBe('設定庫 DB')
    wrapper.unmount()
  })

  it('renders the matched child view in the layout', async () => {
    const { wrapper } = await mountAt('/db/t-char')
    expect(wrapper.find('.child').text()).toBe('CHILD_VIEW')
    wrapper.unmount()
  })
})
