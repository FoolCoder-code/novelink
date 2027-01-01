import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import LayoutSettings from './LayoutSettings.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const toggle = (w: ReturnType<typeof mount>, id: string) => w.get(`#${id}`)

describe('LayoutSettings', () => {
  it('shows the right-panel switch with an info tip after its name', () => {
    const w = mount(LayoutSettings)
    expect(w.get('label[for="inspector-persistent"]').text()).toContain('右側面板常駐 Keep the right panel visible')
    expect(w.get('.nl-switch').element.children[1]?.classList).toContain('info-tip')
    const id = w.get('.nl-switch .info-tip button').attributes('aria-describedby')
    expect([...document.querySelectorAll(`[id="${id}"]`)].at(-1)?.textContent).toContain('Shown only when it has content')
    expect(toggle(w, 'inspector-persistent').attributes('aria-checked')).toBe('false')
  })

  it('reflects the stored value and toggles it', async () => {
    useSettingsStore().inspectorPersistent = true
    const w = mount(LayoutSettings)
    expect(toggle(w, 'inspector-persistent').attributes('aria-checked')).toBe('true')
    await toggle(w, 'inspector-persistent').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('inspectorPersistent', 'false')
  })

  it('keeps the panel off the writing page', async () => {
    const w = mount(LayoutSettings)
    expect(toggle(w, 'write-aside-hidden').attributes('aria-checked')).toBe('false')
    await toggle(w, 'write-aside-hidden').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('writeAsideHidden', 'true')
  })
})

