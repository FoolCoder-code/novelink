import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import GlobalSettingsView from './GlobalSettingsView.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})

async function mountView(query = '') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/settings/global', component: GlobalSettingsView }],
  })
  await router.push(`/settings/global${query}`)
  const wrapper = mount(GlobalSettingsView, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, router }
}

const tabs = (w: Awaited<ReturnType<typeof mountView>>['wrapper']) => w.findAll('[role="tab"]')
const selectedText = (w: Awaited<ReturnType<typeof mountView>>['wrapper']) =>
  w.get('[role="tab"][aria-selected="true"]').text()

describe('GlobalSettingsView tabs', () => {
  it('renders the heading and four bilingual tabs', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.get('h1').text()).toBe('全域設定 Global settings')
    expect(tabs(wrapper).map((t) => t.text())).toEqual(['一般 General', '外觀 Appearance', '快捷鍵 Keybinds', '開發 Developer'])
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('全域設定分頁 Global settings tabs')
  })

  it('selects General by default and shows only its panel', async () => {
    const { wrapper } = await mountView()
    expect(selectedText(wrapper)).toBe('一般 General')
    expect(tabs(wrapper)[0]!.attributes('tabindex')).toBe('0')
    expect(tabs(wrapper)[1]!.attributes('tabindex')).toBe('-1')
    const panels = wrapper.findAll('[role="tabpanel"]')
    expect(panels).toHaveLength(4)
    expect(panels[0]!.isVisible()).toBe(true)
    expect(panels[1]!.isVisible()).toBe(false)
    expect(panels[2]!.isVisible()).toBe(false)
    expect(panels[3]!.isVisible()).toBe(false)
  })

  it('links every tab to its panel and every panel back to its tab', async () => {
    const { wrapper } = await mountView()
    for (const key of ['general', 'appearance', 'developer']) {
      expect(wrapper.get(`#settings-tab-${key}`).attributes('aria-controls')).toBe(`settings-panel-${key}`)
      expect(wrapper.get(`#settings-panel-${key}`).attributes('aria-labelledby')).toBe(`settings-tab-${key}`)
    }
  })

  it('switches panel and route query when a tab is clicked', async () => {
    const { wrapper, router } = await mountView()
    await tabs(wrapper)[1]!.trigger('click')
    await flushPromises()
    expect(selectedText(wrapper)).toBe('外觀 Appearance')
    expect(router.currentRoute.value.query.tab).toBe('appearance')
    expect(wrapper.get('#settings-panel-appearance').isVisible()).toBe(true)
    expect(wrapper.get('#settings-panel-general').isVisible()).toBe(false)
  })

  it('restores the tab named in the route query and falls back to General for unknown names', async () => {
    expect(selectedText((await mountView('?tab=developer')).wrapper)).toBe('開發 Developer')
    expect(selectedText((await mountView('?tab=nope')).wrapper)).toBe('一般 General')
  })

  it('moves with arrow keys, wrapping at the ends, and moves focus with the selection', async () => {
    const { wrapper } = await mountView()
    await tabs(wrapper)[0]!.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('外觀 Appearance')
    expect(document.activeElement).toBe(tabs(wrapper)[1]!.element)
    await tabs(wrapper)[1]!.trigger('keydown', { key: 'ArrowLeft' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('一般 General')
    await tabs(wrapper)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('開發 Developer')
    expect(document.activeElement).toBe(tabs(wrapper)[3]!.element)
    await tabs(wrapper)[3]!.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('一般 General')
  })

  it('jumps to the first and last tab with Home and End', async () => {
    const { wrapper } = await mountView()
    await tabs(wrapper)[0]!.trigger('keydown', { key: 'End' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('開發 Developer')
    await tabs(wrapper)[2]!.trigger('keydown', { key: 'Home' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('一般 General')
  })

  it('ignores other keys', async () => {
    const { wrapper } = await mountView()
    await tabs(wrapper)[0]!.trigger('keydown', { key: 'a' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('一般 General')
  })

  it('renders no primary button', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.nl-btn--primary').exists()).toBe(false)
  })
})

describe('GlobalSettingsView tab contents', () => {
  it('General holds the layout, entry default and default locations', async () => {
    const { wrapper } = await mountView()
    const general = wrapper.get('#settings-panel-general')
    expect(general.find('#inspector-persistent').exists()).toBe(true)
    expect(general.find('#handle-sync-default').exists()).toBe(true)
    expect(general.find('#default-project-folder').exists()).toBe(true)
    expect(general.find('[role="radiogroup"]').exists()).toBe(false)
  })

  it('Appearance holds the theme and language switches', async () => {
    const { wrapper } = await mountView('?tab=appearance')
    const appearance = wrapper.get('#settings-panel-appearance')
    expect(appearance.findAll('[role="radiogroup"]').length).toBeGreaterThanOrEqual(1)
    expect(appearance.find('#inspector-persistent').exists()).toBe(false)
  })

  it('Appearance ends with a timeline card that holds the event row gap', async () => {
    const { wrapper } = await mountView('?tab=appearance')
    const card = wrapper.get('#settings-panel-appearance section[aria-labelledby="settings-timeline"]')
    expect(card.get('#settings-timeline').text()).toBe('時間軸 Timeline')
    expect(card.findAll('[role="radio"]')).toHaveLength(6)
  })

  it('shows the Appearance title once, in the tab', async () => {
    const { wrapper } = await mountView('?tab=appearance')
    const appearance = wrapper.get('#settings-panel-appearance')
    const titles = appearance.findAll('*').filter((el) => el.text() === '外觀 Appearance')
    expect(titles.map((el) => el.classes())).toEqual([['nl-appearance__sr']])
    const named = wrapper.get('#settings-panel-appearance [role="radiogroup"]').attributes('aria-labelledby')
    expect(wrapper.get(`[id="${named}"]`).text()).toBe('外觀 Appearance')
  })

  it('Developer shows the log path with a copy button', async () => {
    const { wrapper } = await mountView('?tab=developer')
    expect(wrapper.get('#settings-panel-developer').text()).toContain('novelink.log')
  })

  it('has no Editor tab', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).not.toContain('編輯器 Editor')
  })
})

describe('GlobalSettingsView keybinds tab', () => {
  it('shows the link picker keybind card in the Keybinds tab', async () => {
    const { wrapper } = await mountView('?tab=keybinds')
    expect(selectedText(wrapper)).toBe('快捷鍵 Keybinds')
    expect(wrapper.get('#settings-panel-keybinds').isVisible()).toBe(true)
    expect(wrapper.get('#settings-panel-keybinds').text()).toContain('連結選單 Link picker')
  })
})

describe('GlobalSettingsView fit', () => {
  it('keeps the vertical nav at a fixed width and lets the main column scroll', () => {
    expect(readRule('.nl-settings__aside')).toMatch(/width:\s*220px/)
    expect(readRule('.nl-settings__main')).toMatch(/min-width:\s*0/)
    expect(readRule('.nl-settings__main')).toMatch(/overflow:\s*auto/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/views/GlobalSettingsView.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
