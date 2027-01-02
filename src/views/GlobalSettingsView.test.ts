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

type View = Awaited<ReturnType<typeof mountView>>['wrapper']
const pages = (w: View) => w.findAll('.nl-settings-nav a')
const branches = (w: View) => w.findAll('.nl-settings-nav button')
const open = (w: View) => w.findAll('.nl-settings-page').filter((page) => page.isVisible()).map((page) => page.attributes('id'))
const current = (w: View) => w.findAll('.nl-settings-nav [aria-current]').map((row) => row.text())
const zh = (text: string) => text.split(' ')[0]

describe('GlobalSettingsView tree', () => {
  it('goes from what everyone needs to what few need, in branches and pages', async () => {
    const { wrapper } = await mountView()
    const top = wrapper.findAll('nav > ul > li').map((li) => [zh(li.get('.nl-item').text()), li.findAll('.nl-settings-nav--in a').map((a) => zh(a.text()))])
    expect(top).toEqual([
      ['一般', ['檔案位置', '更新', '語言與日期']],
      ['行為', ['面板與專注模式', '時間軸操作', '關係圖效能', '快捷鍵']],
      ['外觀', ['介面', '主題與背景', '文字大小', '時間軸外觀']],
      ['寫作與預設', ['編輯器', '字數', '版本歷程', '條目', '欄位預設']],
      ['AI', ['Advisor', 'MCP']],
      ['關於', []],
    ])
  })

  it('gives every page its own name, since the title shows only that name', async () => {
    const { wrapper } = await mountView()
    const names = pages(wrapper).map((a) => a.text())
    expect(new Set(names).size).toBe(names.length)
  })

  it('opens 語言與日期 by default and for an unknown name, and the named one otherwise', async () => {
    const cases = [
      ['', 'language', '語言與日期 Language and date'],
      ['?tab=nope', 'language', '語言與日期 Language and date'],
      ['?tab=history', 'history', '版本歷程 Version history'],
      ['?tab=interface', 'interface', '介面 Interface'],
    ]
    for (const [query, id, name] of cases) {
      const { wrapper } = await mountView(query)
      expect(open(wrapper)).toEqual([`settings-page-${id}`])
      expect(current(wrapper)).toEqual([name])
      expect(wrapper.get('h1').text()).toBe(`全域設定 Global settings · ${name}`)
      wrapper.unmount()
    }
  })

  it('has a page with at least one card behind every entry, in the same order', async () => {
    const { wrapper } = await mountView()
    const ids = pages(wrapper).map((a) => `settings-page-${new URL(a.attributes('href')!, 'http://x').searchParams.get('tab')}`)
    expect(wrapper.findAll('.nl-settings-page').map((page) => page.attributes('id'))).toEqual(ids)
    for (const page of wrapper.findAll('.nl-settings-page')) expect(page.findAll('.nl-settings-card').length).toBeGreaterThan(0)
  })

  it('sends a page name from before the regrouping to the page that now holds it', async () => {
    for (const [old, id] of [['timeline', 'timeline-look'], ['advanced', 'about']]) {
      const { wrapper } = await mountView(`?tab=${old}`)
      expect(open(wrapper), old).toEqual([`settings-page-${id}`])
      wrapper.unmount()
    }
  })

  it('keeps the name of every page that kept its cards', async () => {
    const { wrapper } = await mountView()
    const ids = pages(wrapper).map((a) => new URL(a.attributes('href')!, 'http://x').searchParams.get('tab'))
    for (const kept of ['locations', 'updates', 'interface', 'theme', 'text', 'editor', 'words', 'history', 'entries', 'presets', 'graph', 'keybinds', 'advisor', 'mcp', 'about']) expect(ids).toContain(kept)
  })

  it('switches the page and the route on a click', async () => {
    const { wrapper, router } = await mountView()
    await pages(wrapper).find((a) => a.text().startsWith('文字大小'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe('text')
    expect(open(wrapper)).toEqual(['settings-page-text'])
  })

  it('folds a branch without leaving the page, and marks it while it hides the open page', async () => {
    const { wrapper } = await mountView('?tab=interface')
    const appearance = branches(wrapper)[2]!
    expect(appearance.attributes('aria-expanded')).toBe('true')
    await appearance.trigger('click')
    expect(appearance.attributes('aria-expanded')).toBe('false')
    expect(pages(wrapper).some((a) => a.text().startsWith('介面'))).toBe(false)
    expect(current(wrapper)).toEqual(['外觀 Appearance'])
    expect(open(wrapper)).toEqual(['settings-page-interface'])
    await appearance.trigger('click')
    expect(current(wrapper)).toEqual(['介面 Interface'])
  })

  it('keeps a half-filled form while another page is open', async () => {
    const { wrapper, router } = await mountView('?tab=presets')
    await wrapper.get('#settings-page-presets input[type="text"]').setValue('年齡')
    await router.replace('/settings/global?tab=about')
    await router.replace('/settings/global?tab=presets')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('#settings-page-presets input[type="text"]').element.value).toBe('年齡')
  })

  it('renders one primary button, the Slot presets save', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(1)
    expect(wrapper.get('#settings-page-presets').find('.nl-btn--primary').exists()).toBe(true)
  })
})

describe('GlobalSettingsView pages', () => {
  it('puts each setting where its name says', async () => {
    const { wrapper } = await mountView()
    const homes: Record<string, string[]> = {
      locations: ['#default-project-folder'],
      updates: ['#updates-auto-check'],
      language: ['#language-primary', '#date-format'],
      panels: ['#inspector-persistent'],
      'timeline-behavior': ['#settings-lane-range'],
      interface: ['#status-flash-gradual', '#timeline-motion'],
      theme: ['[aria-labelledby="settings-theme"] [role="radio"]', '#bg-animate'],
      text: ['#settings-font-size', '#settings-editor-font-size'],
      editor: ['#settings-mention-style', '#editor-line-height'],
      words: ['#count-letters'],
      history: ['#snapshot-retention'],
      entries: ['#handle-sync-default'],
      'timeline-look': ['#settings-row-gap', '[aria-labelledby="settings-event-style"]'],
      graph: ['#graph-performance'],
      keybinds: ['.nl-keybind__row'],
    }
    for (const [id, inside] of Object.entries(homes)) for (const selector of inside) expect(wrapper.get(`#settings-page-${id}`).find(selector).exists(), `${id} ${selector}`).toBe(true)
  })

  it('tags what is saved but has no effect yet', async () => {
    const { wrapper } = await mountView()
    const off = wrapper.findAll('.nl-settings-card__off').map((tag) => tag.element.closest('section')!.getAttribute('aria-labelledby'))
    expect(off).toEqual(['settings-ai-advisor', 'settings-ai-mcp'])
  })

  it('has no key or endpoint field on the AI pages', async () => {
    const { wrapper } = await mountView()
    for (const id of ['advisor', 'mcp']) expect(wrapper.get(`#settings-page-${id}`).findAll('input, select, textarea')).toHaveLength(0)
  })

  it('shows the log path under About', async () => {
    const { wrapper } = await mountView('?tab=about')
    expect(wrapper.get('#settings-page-about').text()).toContain('novelink.log')
  })

  it('shows the timeline create-drag keybind with its Shift default', async () => {
    const { wrapper } = await mountView('?tab=keybinds')
    const row = wrapper.get('#settings-page-keybinds').findAll('.nl-keybind__row').find((r) => r.text().includes('時間軸建立'))
    expect(row?.text()).toContain('Shift')
  })
})
