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


describe('LayoutSettings focus status bar', () => {
  it('offers the three choices, shows the stored one and saves a new one', async () => {
    const w = mount(LayoutSettings)
    const group = w.get('[aria-label="專注模式的狀態列 Status bar in focus mode"]')
    const items = group.findAll('button')
    expect(items.map((b) => b.text())).toEqual(['一律顯示 Always', '有訊息時顯示 While there is a message', '不顯示 Never'])
    expect(items[1]!.attributes('aria-checked')).toBe('true')
    await items[2]!.trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('focusStatusBar', '"never"')
  })

  it('says where messages go when the bar never shows', () => {
    const w = mount(LayoutSettings)
    const id = w.get('.nl-focus-status .info-tip button').attributes('aria-describedby')
    expect([...document.querySelectorAll(`[id="${id}"]`)].at(-1)?.textContent).toContain('messages show once you leave focus mode')
  })
})
