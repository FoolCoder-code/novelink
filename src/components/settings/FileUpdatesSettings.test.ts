import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { useAppUpdateStore } from '@/stores/appUpdate'
import FileUpdatesSettings from './FileUpdatesSettings.vue'

vi.mock('@/api/registry')
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }))

beforeEach(() => setActivePinia(createPinia()))

it('offers a check, then the found version to download, then a restart to install it', async () => {
  const wrapper = mount(FileUpdatesSettings)
  const app = useAppUpdateStore()
  const look = vi.spyOn(app, 'lookFor').mockResolvedValue()
  await wrapper.get('#updates-check').trigger('click')
  expect(look).toHaveBeenCalledWith(false)
  app.state = 'available'
  app.version = '0.1.2'
  await wrapper.vm.$nextTick()
  expect(wrapper.get('#updates-download').text()).toContain('0.1.2')
  expect(wrapper.get('[role="status"]').text()).toContain('0.1.2')
  app.state = 'downloading'
  app.progress = 0.4
  await wrapper.vm.$nextTick()
  expect(wrapper.get('#updates-download').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[role="status"]').text()).toContain('40%')
  expect(wrapper.find('#updates-install').exists()).toBe(false)
  app.state = 'ready'
  await wrapper.vm.$nextTick()
  expect(wrapper.get('#updates-install').text()).toContain('重新啟動並安裝')
})
