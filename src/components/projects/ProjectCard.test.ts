import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import type { ProjectRecord } from '@/api/registry'
import ProjectCard from './ProjectCard.vue'

beforeEach(() => {
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

const project: ProjectRecord = {
  id: 'p1',
  path: '/p/novel',
  name: '灰港之夜',
  groupId: 'g1',
  archived: false,
  lastOpened: new Date(2026, 9, 16, 9, 12).getTime(),
  wordCount: 38210,
  entryCount: null,
  missing: false,
}

function openMenu(wrapper: ReturnType<typeof mount>) {
  return wrapper.get('button[aria-label="更多動作 More actions"]').trigger('click')
}

describe('ProjectCard', () => {
  // The fixture timestamp is relative to "today": pin the clock so the test never rots.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 16, 12, 0))
  })
  afterEach(() => vi.useRealTimers())

  it('shows name, counts with a dash for null, and the last-opened text', () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    expect(wrapper.text()).toContain('灰港之夜')
    expect(wrapper.text()).toContain('38,210 字 · — 條目')
    expect(wrapper.text()).toContain('今天 09:12')
  })

  it('marks the card as a project with a boxed PROJECT tag', () => {
    const tag = mount(ProjectCard, { props: { project } }).get('.pc__kind')
    expect(tag.text()).toBe('PROJECT')
    expect(tag.classes()).toContain('nl-tag')
    expect(readRule('.pc__kind')).toMatch(/color:\s*var\(--accent-text\)/)
  })

  it('shows a green dot with an Open label only when current is set', () => {
    const closed = mount(ProjectCard, { props: { project } }).get('.pc__dot')
    expect(closed.classes()).not.toContain('pc__dot--open')
    expect(closed.attributes('aria-label')).toBe('未開啟 Not open')
    expect(closed.attributes('title')).toBe('未開啟 Not open')

    const open = mount(ProjectCard, { props: { project, current: true } }).get('.pc__dot')
    expect(open.classes()).toContain('pc__dot--open')
    expect(open.attributes('aria-label')).toBe('目前開啟 Open')
    expect(open.attributes('title')).toBe('目前開啟 Open')
  })

  it('paints the dot grey by default and success-green when open', () => {
    expect(readRule('.pc__dot')).toMatch(/background:\s*var\(--ink-muted\)/)
    expect(readRule('.pc__dot--open')).toMatch(/background:\s*var\(--success\)/)
  })

  it('does not show the open state as a text pill', () => {
    expect(mount(ProjectCard, { props: { project, current: true } }).text()).not.toContain('目前開啟')
  })

  it('emits open when the name button is clicked', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await wrapper.get('button.pc__open').trigger('click')
    expect(wrapper.emitted('open')?.[0]).toEqual([project])
  })

  it('offers archive or restore from the menu and emits toggleArchive', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await openMenu(wrapper)
    const items = wrapper.findAll('[role="menuitem"]')
    expect(items[0].text()).toBe('封存 Archive')
    await items[0].trigger('click')
    expect(wrapper.emitted('toggleArchive')?.[0]).toEqual([project])
  })

  it('labels restore for archived projects', async () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, archived: true } } })
    await openMenu(wrapper)
    expect(wrapper.findAll('[role="menuitem"]')[0].text()).toBe('還原 Restore')
  })

  it('states that forgetting does not delete files', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await openMenu(wrapper)
    const forget = wrapper.findAll('[role="menuitem"]')[1]
    expect(forget.text()).toBe('從清單移除（不刪除檔案） Remove from list (files kept)')
    await forget.trigger('click')
    expect(wrapper.emitted('forget')?.[0]).toEqual([project])
  })

  it('renders a missing card as unboxed danger text, and no open button', async () => {
    const missing = { ...project, missing: true }
    const wrapper = mount(ProjectCard, { props: { project: missing } })
    const badge = wrapper.get('.pc__missing')
    expect(badge.text()).toBe('找不到 Missing')
    expect(badge.classes()).not.toContain('nl-tag')
    expect(readRule('.pc__missing')).toMatch(/color:\s*var\(--danger\)/)
    expect(readRule('.pc__missing')).not.toMatch(/border/)
    expect(wrapper.find('button.pc__open').exists()).toBe(false)
    await wrapper.findAll('.pc__actions button')[0].trigger('click')
    expect(wrapper.text()).toContain('重新定位 Locate')
    expect(wrapper.emitted('locate')?.[0]).toEqual([missing])
  })

  it('uses a compact row in list mode', () => {
    const wrapper = mount(ProjectCard, { props: { project, mode: 'list' } })
    expect(wrapper.classes()).toContain('pc--list')
    expect(wrapper.find('.pc__cover').exists()).toBe(false)
  })

  it('renders the cover through a disabled ImagePlaceholder', () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    const cover = wrapper.findComponent(ImagePlaceholder)
    expect(cover.exists()).toBe(true)
    expect(cover.props('label')).toBe('封面 Cover')
    expect(cover.props('disabled')).toBe(true)
  })

  it('gives both missing-card actions the secondary button class', () => {
    const missing = mount(ProjectCard, { props: { project: { ...project, missing: true } } })
    const buttons = missing.findAll('.pc__actions button')
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect(button.classes()).toEqual(expect.arrayContaining(['nl-btn--xs', 'nl-btn--secondary']))
  })

  it('lets the top row and tags wrap without overflow', () => {
    const top = readRule('.pc__top')
    expect(top).toMatch(/flex-wrap:\s*wrap/)
    expect(top).toMatch(/min-width:\s*0/)
    expect(readRule('.pc__tags .nl-tag')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.pc__tags .nl-tag')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.pc__tags .nl-tag')).toMatch(/max-width:\s*100%/)
    const wrapper = mount(ProjectCard, { props: { project, current: true } })
    expect(wrapper.find('.pc__tags').exists()).toBe(true)
    expect(wrapper.find('.pc__dot').exists()).toBe(true)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/projects/ProjectCard.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
