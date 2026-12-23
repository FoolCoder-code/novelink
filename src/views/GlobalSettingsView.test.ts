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
      ['一般', ['檔案位置', '更新']],
      ['外觀', ['介面', '主題與背景', '文字大小']],
      ['寫作', ['編輯器', '字數', '版本歷程']],
      ['設定庫', ['條目', '欄位預設']],
      ['時間軸', []],
      ['關係圖', []],
      ['快捷鍵', []],
      ['AI', ['Advisor', 'MCP']],
      ['進階', []],
      ['關於', []],
    ])
  })

  it('opens 介面 by default and for an unknown name, and the named one otherwise', async () => {
    for (const [query, id, name] of [['', 'interface', '介面 Interface'], ['?tab=nope', 'interface', '介面 Interface'], ['?tab=history', 'history', '版本歷程 Version history']]) {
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

  it('switches the page and the route on a click', async () => {
    const { wrapper, router } = await mountView()
    await pages(wrapper).find((a) => a.text().startsWith('文字大小'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe('text')
    expect(open(wrapper)).toEqual(['settings-page-text'])
  })

  it('folds a branch without leaving the page, and marks it while it hides the open page', async () => {
    const { wrapper } = await mountView()
    const appearance = branches(wrapper)[1]!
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
      interface: ['#language-primary', '#date-format', '#inspector-persistent', '#status-flash-gradual', '#timeline-motion'],
      locations: ['#default-project-folder'],
      updates: ['#updates-auto-check'],
      theme: ['[aria-labelledby="settings-theme"] [role="radio"]', '#bg-animate'],
      text: ['#settings-font-size', '#settings-editor-font-size'],
      editor: ['#settings-mention-style', '#editor-line-height'],
      words: ['#count-letters'],
      history: ['#snapshot-retention'],
      entries: ['#handle-sync-default'],
      timeline: ['#settings-row-gap', '#settings-lane-range'],
      graph: ['#graph-performance'],
      keybinds: ['.nl-keybind__row'],
    }
    for (const [id, inside] of Object.entries(homes)) for (const selector of inside) expect(wrapper.get(`#settings-page-${id}`).find(selector).exists(), `${id} ${selector}`).toBe(true)
  })

  it('tags what is saved but has no effect yet', async () => {
    const { wrapper } = await mountView()
    const off = wrapper.findAll('.nl-settings-card__off').map((tag) => tag.element.closest('section')!.getAttribute('aria-labelledby'))
    expect(off).toEqual(['settings-date-format', 'settings-editor-defaults', 'settings-ai-advisor', 'settings-ai-mcp'])
  })

  it('has no key or endpoint field on the AI pages', async () => {
    const { wrapper } = await mountView()
    for (const id of ['advisor', 'mcp']) expect(wrapper.get(`#settings-page-${id}`).findAll('input, select, textarea')).toHaveLength(0)
  })

  it('shows the log path under Advanced', async () => {
    const { wrapper } = await mountView('?tab=advanced')
    expect(wrapper.get('#settings-page-advanced').text()).toContain('novelink.log')
  })

  it('shows the timeline create-drag keybind with its Shift default', async () => {
    const { wrapper } = await mountView('?tab=keybinds')
    const row = wrapper.get('#settings-page-keybinds').findAll('.nl-keybind__row').find((r) => r.text().includes('時間軸建立'))
    expect(row?.text()).toContain('Shift')
  })
})
