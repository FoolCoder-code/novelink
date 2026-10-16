import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
    isMaximized: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
  }),
}))

import App from './App.vue'
import { createAppRouter } from './router'

async function mountAt(path: string) {
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('App', () => {
  it('marks the matching DB nav item as the current page', async () => {
    const { wrapper } = await mountAt('/db')
    const db = wrapper.find('button[aria-label="設定庫 DB"]')
    expect(db.attributes('aria-current')).toBe('page')
  })

  it('shows the GROUP label only in group scope', async () => {
    const group = await mountAt('/group/db')
    expect(group.wrapper.find('.nl-titlebar__scope').text()).toBe('GROUP')

    const project = await mountAt('/db')
    expect(project.wrapper.find('.nl-titlebar__scope').exists()).toBe(false)
  })

  it('navigates when a nav button is clicked', async () => {
    const { wrapper, router } = await mountAt('/db')
    await wrapper.find('button[aria-label="寫作 Writing"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write')
  })
})
