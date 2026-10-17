import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import StubView from './StubView.vue'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  useLanguageStore().setSecondary('off')
})

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/timeline', component: StubView },
      { path: '/group/timeline', component: StubView },
    ],
  })
  await router.push(path)
  return mount(StubView, { global: { plugins: [router] } })
}

describe('StubView', () => {
  it('shows the nav title in the primary language', async () => {
    const wrapper = await mountAt('/timeline')
    expect(wrapper.get('h1').text()).toBe('時間軸')
  })

  it('updates the title when the language changes', async () => {
    const wrapper = await mountAt('/group/timeline')
    useLanguageStore().setPrimary('en')
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('Timeline')
    expect(wrapper.get('p').text()).toBe('Not implemented yet')
  })
})
