import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { h } from 'vue'
import { getTypeCounts } from '@/api/summary'
import { listTypes } from '@/api/world'
import DbLayout from './DbLayout.vue'

vi.mock('@/api/world')
vi.mock('@/api/summary')

const child = { render: () => h('p', { class: 'child' }, 'CHILD_VIEW') }
const Root = { render: () => h(RouterView) }

async function mountAt(path: string) {
  const pinia = createPinia()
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
