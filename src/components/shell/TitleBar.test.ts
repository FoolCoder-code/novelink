import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const win = vi.hoisted(() => ({
  minimize: vi.fn(() => Promise.resolve()),
  toggleMaximize: vi.fn(() => Promise.resolve()),
  close: vi.fn(() => Promise.resolve()),
  isMaximized: vi.fn(() => Promise.resolve(false)),
  onResized: vi.fn(() => Promise.resolve(() => {})),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => win,
}))

import TitleBar from './TitleBar.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('TitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    win.isMaximized.mockResolvedValue(false)
  })

  it('marks the root as a Tauri drag region', () => {
    const wrapper = mount(TitleBar)
    expect(wrapper.attributes()).toHaveProperty('data-tauri-drag-region')
  })

  it('gives the project name the same mono font as the brand', () => {
    const wrapper = mount(TitleBar, { props: { projectName: '長篇 Novel' } })
    expect(wrapper.get('.nl-titlebar__project').text()).toBe('長篇 Novel')
    const source = readFileSync(resolve(process.cwd(), 'src/components/shell/TitleBar.vue'), 'utf8')
    const rule = source.match(/\.nl-titlebar__project \{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toContain('font-family: var(--font-mono)')
    expect(rule).toContain('font-size: 11px')
    expect(rule).toContain('letter-spacing: .02em')
    expect(rule).toContain('color: var(--ink-muted)')
  })

  it('renders three window buttons with bilingual aria-labels', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    const buttons = wrapper.findAll('.nl-wc button')
    expect(buttons).toHaveLength(3)
    expect(buttons.map((b) => b.attributes('aria-label'))).toEqual([
      '最小化 Minimize',
      '最大化 Maximize',
      '關閉 Close',
    ])
    buttons.forEach((b) => expect(b.attributes('type')).toBe('button'))
  })

  it('calls minimize, toggleMaximize and close on the matching buttons', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    const [minimizeBtn, maximizeBtn, closeBtn] = wrapper.findAll('.nl-wc button')

    await minimizeBtn.trigger('click')
    expect(win.minimize).toHaveBeenCalledTimes(1)
    expect(win.toggleMaximize).not.toHaveBeenCalled()
    expect(win.close).not.toHaveBeenCalled()

    await maximizeBtn.trigger('click')
    expect(win.toggleMaximize).toHaveBeenCalledTimes(1)

    await closeBtn.trigger('click')
    expect(win.close).toHaveBeenCalledTimes(1)
  })

  it('shows the restore label when the window is maximized', async () => {
    win.isMaximized.mockResolvedValue(true)
    const wrapper = mount(TitleBar)
    await flushPromises()
    expect(wrapper.findAll('.nl-wc button')[1].attributes('aria-label')).toBe('還原 Restore')
  })

  it('renders a PROJECT tag in a project window', () => {
    const tag = mount(TitleBar, { props: { windowKind: 'project' } }).get('.nl-titlebar__scope')
    expect(tag.classes()).toContain('nl-tag')
    expect(tag.text()).toBe('PROJECT')
    expect(tag.attributes('aria-label')).toBe('專案視窗 Project window')
  })

  it('renders a GROUP tag in a group window', () => {
    const tag = mount(TitleBar, { props: { windowKind: 'group' } }).get('.nl-titlebar__scope')
    expect(tag.classes()).toContain('nl-tag')
    expect(tag.text()).toBe('GROUP')
    expect(tag.attributes('aria-label')).toBe('群組視窗 Group window')
  })

  it('renders no window tag when the window kind is unset', () => {
    expect(mount(TitleBar).find('.nl-titlebar__scope').exists()).toBe(false)
  })

  it('draws the accent line only in a group window', () => {
    expect(mount(TitleBar, { props: { windowKind: 'group' } }).classes()).toContain('nl-titlebar--group')
    expect(mount(TitleBar, { props: { windowKind: 'project' } }).classes()).not.toContain('nl-titlebar--group')
    expect(mount(TitleBar).classes()).not.toContain('nl-titlebar--group')
  })

  it('paints the group line with the accent token and no hard-coded color', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/shell/TitleBar.vue'), 'utf8')
    const rule = source.match(/\.nl-titlebar--group \{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toContain('var(--accent)')
    expect(rule).not.toMatch(/#|rgb|hsl/)
  })

  it('renders the project name with the drag attribute only when set', async () => {
    const withProject = mount(TitleBar, { props: { projectName: '黑塔劄記' } })
    await flushPromises()
    const project = withProject.find('.nl-titlebar__project')
    expect(project.text()).toBe('黑塔劄記')
    expect(project.attributes()).toHaveProperty('data-tauri-drag-region')

    const withoutProject = mount(TitleBar)
    await flushPromises()
    expect(withoutProject.find('.nl-titlebar__project').exists()).toBe(false)
  })

  it('renders the search button with aria attributes and no drag attribute', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    const search = wrapper.find('.nl-titlebar__search')
    expect(search.element.tagName).toBe('BUTTON')
    expect(search.attributes('type')).toBe('button')
    expect(search.attributes('aria-label')).toBe('搜尋 Search')
    expect(search.attributes('aria-keyshortcuts')).toBe('Control+K')
    expect(search.text()).toContain('搜尋或輸入指令')
    expect(search.text()).toContain('Ctrl K')
    expect(search.attributes()).not.toHaveProperty('data-tauri-drag-region')
  })

  it('emits search when the search button is clicked', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    await wrapper.find('.nl-titlebar__search').trigger('click')
    expect(wrapper.emitted('search')).toHaveLength(1)
  })

  it('keeps the search text and Ctrl K hint on one line and lets the search box shrink', () => {
    expect(readRule('.nl-titlebar__search')).toMatch(/min-width:\s*0/)
    expect(readRule('.nl-titlebar__search')).toMatch(/flex:\s*0 1 380px/)
    expect(readRule('.nl-titlebar__search')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.nl-titlebar__search span')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.nl-titlebar__search span')).toMatch(/overflow:\s*hidden/)
    expect(readRule('.nl-titlebar__search span')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.nl-titlebar__search .nl-kbd')).toMatch(/flex:\s*none/)
    expect(readRule('.nl-titlebar__search .nl-kbd')).toMatch(/white-space:\s*nowrap/)
  })

  it('keeps the brand, scope tag and window buttons from shrinking, and the project name ellipsizes', () => {
    expect(readRule('.nl-titlebar__brand')).toMatch(/flex:\s*none/)
    expect(readRule('.nl-titlebar__scope')).toMatch(/flex:\s*none/)
    expect(readRule('.nl-wc')).toMatch(/flex:\s*none/)
    expect(readRule('.nl-wc svg')).toMatch(/width:\s*18px/)
    expect(readRule('.nl-titlebar__project')).toMatch(/min-width:\s*0/)
    expect(readRule('.nl-titlebar__project')).toMatch(/text-overflow:\s*ellipsis/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/shell/TitleBar.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
