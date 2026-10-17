import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import GlobalSettingsView from './GlobalSettingsView.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

function mountView() {
  return mount(GlobalSettingsView)
}

describe('GlobalSettingsView', () => {
  it('shows the heading and the layout section', () => {
    const w = mountView()
    expect(w.get('h1').text()).toBe('全域設定 Global settings')
    expect(w.get('h2').text()).toBe('版面 Layout')
  })

  it('renders the inspector switch labelled with an info tip before its title', () => {
    const w = mountView()
    const switches = w.findAll('[role="switch"]')
    expect(switches).toHaveLength(2)
    const sw = switches[0]!
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(w.get('label[for="inspector-persistent"]').text()).toContain('右側面板常駐 Keep the right panel visible')
    expect(w.get('.nl-switch').element.firstElementChild?.classList).toContain('info-tip')
    expect(w.get('.info-tip button').attributes('aria-label')).toBe('說明 Info')
    expect(w.get('[role="tooltip"]').text()).toBe('關閉時，右側面板只在有內容時顯示 Shown only when it has content')
    expect(w.get('.nl-switch__track').attributes('type')).toBe('button')
  })

  it('reflects the stored value in aria-checked', () => {
    useSettingsStore().inspectorPersistent = true
    const w = mountView()
    expect(w.get('[role="switch"]').attributes('aria-checked')).toBe('true')
  })

  it('toggles the setting when the switch is clicked', async () => {
    const w = mountView()
    await w.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'true')
    expect(w.get('[role="switch"]').attributes('aria-checked')).toBe('true')
    await w.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenLastCalledWith('inspectorPersistent', 'false')
  })

  it('toggles the setting when the label is clicked', async () => {
    const w = mountView()
    await w.get('label').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'true')
  })

  it('shows a toast and keeps the old value when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const w = mountView()
    await w.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(w.get('[role="switch"]').attributes('aria-checked')).toBe('false')
    expect(useToastStore().current?.text).toBe('寫入失敗')
    useToastStore().clear()
  })

  it('renders no primary button', () => {
    expect(mountView().find('.nl-btn--primary').exists()).toBe(false)
  })
})
