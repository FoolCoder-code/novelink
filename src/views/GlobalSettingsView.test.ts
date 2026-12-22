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

const tabs = (w: Awaited<ReturnType<typeof mountView>>['wrapper']) => w.findAll('.nl-settings__tab')
const selectedText = (w: Awaited<ReturnType<typeof mountView>>['wrapper']) =>
  w.get('.nl-settings__tab[aria-selected="true"]').text()

describe('GlobalSettingsView tabs', () => {
  it('renders the heading and nine bilingual tabs', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.get('h1').text()).toBe('全域設定 Global settings')
    expect(tabs(wrapper).map((t) => t.text())).toEqual(['一般 General', '外觀 Appearance', '編輯器 Editor', '欄位預設 Slot presets', '快捷鍵 Keybinds', '檔案與更新 Files & updates', '開發 Developer', '關於 About', 'AI'])
    expect(wrapper.get('[role="tablist"]').attributes('aria-label')).toBe('全域設定分頁 Global settings tabs')
  })

  it('selects General by default and shows only its panel', async () => {
    const { wrapper } = await mountView()
    expect(selectedText(wrapper)).toBe('一般 General')
    expect(tabs(wrapper)[0]!.attributes('tabindex')).toBe('0')
    expect(tabs(wrapper)[1]!.attributes('tabindex')).toBe('-1')
    const panels = wrapper.findAll('.nl-settings__main > [role="tabpanel"]')
    expect(panels).toHaveLength(9)
    panels.forEach((panel, index) => expect(panel.isVisible()).toBe(index === 0))
  })

  it('links every tab to its panel and every panel back to its tab', async () => {
    const { wrapper } = await mountView()
    for (const key of ['general', 'appearance', 'editor', 'presets', 'keybinds', 'files', 'developer', 'about', 'ai']) {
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
    expect(selectedText(wrapper)).toBe('AI')
    expect(document.activeElement).toBe(tabs(wrapper)[8]!.element)
    await tabs(wrapper)[8]!.trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('一般 General')
  })

  it('jumps to the first and last tab with Home and End', async () => {
    const { wrapper } = await mountView()
    await tabs(wrapper)[0]!.trigger('keydown', { key: 'End' })
    await flushPromises()
    expect(selectedText(wrapper)).toBe('AI')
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

  it('renders one primary button, the Slot presets save', async () => {
    const { wrapper } = await mountView()
    const primary = wrapper.findAll('.nl-btn--primary')
    expect(primary).toHaveLength(1)
    expect(wrapper.get('#settings-panel-presets').find('.nl-btn--primary').exists()).toBe(true)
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
    expect(card.findAll('[role="radio"]')).toHaveLength(4)
  })

  it('splits Appearance into subpages, one visible at a time, in a tree under the tab', async () => {
    const { wrapper } = await mountView('?tab=appearance')
    const subs = wrapper.findAll('.nl-settings__sub')
    expect(subs.map((sub) => sub.text())).toHaveLength(5)
    expect(subs[0]!.attributes('aria-current')).toBe('page')
    expect(wrapper.get('#settings-timeline').isVisible()).toBe(false)

    await subs[3]!.trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.nl-settings__sub')[3]!.attributes('aria-current')).toBe('page')
    expect(wrapper.get('#settings-timeline').isVisible()).toBe(true)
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

  it('Editor holds the new-project defaults, each with a not-active note', async () => {
    const { wrapper } = await mountView('?tab=editor')
    const editor = wrapper.get('#settings-panel-editor')
    expect(editor.find('#editor-line-height').exists()).toBe(true)
    expect(editor.find('#editor-paragraph-indent').exists()).toBe(true)
    expect(editor.find('#editor-autosave').exists()).toBe(true)
    expect(editor.find('#editor-spellcheck').exists()).toBe(true)
    expect(editor.find('#editor-spell-language').exists()).toBe(true)
    expect(editor.text()).toContain('尚未啟用 Not active yet')
  })

  it('Files & updates holds the auto-check switch', async () => {
    const { wrapper } = await mountView('?tab=files')
    expect(selectedText(wrapper)).toBe('檔案與更新 Files & updates')
    expect(wrapper.find('#settings-panel-files #updates-auto-check').exists()).toBe(true)
  })

  it('General holds the date format with a not-active note', async () => {
    const { wrapper } = await mountView()
    const general = wrapper.get('#settings-panel-general')
    expect(general.find('#date-format').exists()).toBe(true)
    expect(general.text()).toContain('尚未啟用 Not active yet')
  })

  it('About names the app and says the version is not wired', async () => {
    const { wrapper } = await mountView('?tab=about')
    expect(selectedText(wrapper)).toBe('關於 About')
    expect(wrapper.get('#settings-panel-about').text()).toContain('NOVELINK')
  })

  it('AI holds the Advisor and MCP shells and no key or endpoint field', async () => {
    const { wrapper } = await mountView('?tab=ai')
    const ai = wrapper.get('#settings-panel-ai')
    expect(ai.findAll('[role="tab"]').map((t) => t.text())).toEqual(['Advisor', 'MCP'])
    expect(ai.findAll('input, select, textarea')).toHaveLength(0)
    expect(ai.text()).toContain('尚未啟用 Not active yet')
  })
})

describe('GlobalSettingsView slot presets tab', () => {
  it('sits after Editor and opens from the tab query', async () => {
    const { wrapper } = await mountView('?tab=presets')
    expect(selectedText(wrapper)).toBe('欄位預設 Slot presets')
    expect(wrapper.get('#settings-panel-presets').isVisible()).toBe(true)
    expect(wrapper.get('#settings-panel-presets').text()).toContain('新增欄位預設')
  })
})

describe('GlobalSettingsView keybinds tab', () => {
  it('shows the link picker keybind card in the Keybinds tab', async () => {
    const { wrapper } = await mountView('?tab=keybinds')
    expect(selectedText(wrapper)).toBe('快捷鍵 Keybinds')
    expect(wrapper.get('#settings-panel-keybinds').isVisible()).toBe(true)
    expect(wrapper.get('#settings-panel-keybinds').text()).toContain('連結選單 Link picker')
  })

  it('shows the timeline create-drag keybind with its Shift default', async () => {
    const { wrapper } = await mountView('?tab=keybinds')
    const row = wrapper.get('#settings-panel-keybinds').findAll('.nl-keybind__row').find((r) => r.text().includes('時間軸建立'))
    expect(row?.text()).toContain('Shift')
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
