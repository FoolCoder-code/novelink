import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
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

// The menu opens on the body, outside the card, so every card is unmounted after its test.
const page = new DOMWrapper(document.body)
enableAutoUnmount(afterEach)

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

  it('uses the cover placeholder dot as the status dot, with no extra dot next to the tag', () => {
    const wrapper = mount(ProjectCard, { props: { project, current: true } })
    expect(wrapper.find('.pc__dot').exists()).toBe(false)
    expect(wrapper.find('.pc__dot--open').exists()).toBe(false)
    expect(wrapper.find('.pc__tags').text()).toBe('PROJECT')
    expect(wrapper.findComponent(ImagePlaceholder).classes()).toContain('pc__cover--open')
  })

  it('keeps the cover button named as the cover, and describes it with the state', () => {
    const wrapper = mount(ProjectCard, { props: { project, current: true } })
    const button = wrapper.get('.pc__cover button')
    expect(button.attributes('aria-label')).toBe('封面 Cover')
    expect(wrapper.get(`[id="${button.attributes('aria-describedby')}"]`).text()).toBe('使用中 In use')
  })

  it('describes the cover with the state text for each status', () => {
    const describedText = (wrapper: ReturnType<typeof mount>) => {
      const id = wrapper.get('.pc__cover button').attributes('aria-describedby') ?? ''
      return wrapper.get(`[id="${id}"]`).text()
    }
    expect(describedText(mount(ProjectCard, { props: { project } }))).toBe('未開啟 Not open')
    expect(describedText(mount(ProjectCard, { props: { project, current: true } }))).toBe('使用中 In use')
    expect(describedText(mount(ProjectCard, { props: { project: { ...project, missing: true } } }))).toBe('找不到 Missing')
  })

  it('treats a missing project as missing even when it is marked current', () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, missing: true }, current: true } })
    expect(wrapper.findComponent(ImagePlaceholder).classes()).toContain('pc__cover--missing')
    expect(wrapper.findComponent(ImagePlaceholder).classes()).not.toContain('pc__cover--open')
  })

  it('paints the dot grey by default, success-green when open and danger-red when missing', () => {
    expect(readRule('.pc__cover')).toMatch(/--cover-dot:\s*var\(--ink-muted\)/)
    expect(readRule('.pc__cover--open')).toMatch(/--cover-dot:\s*var\(--success\)/)
    expect(readRule('.pc__cover--missing')).toMatch(/--cover-dot:\s*var\(--danger\)/)
    expect(readRule('.pc__cover :deep(.nl-img-b)')).toMatch(/background:\s*var\(--cover-dot\)/)
  })

  it('does not show the open state as a text pill', () => {
    expect(mount(ProjectCard, { props: { project, current: true } }).get('.pc__tags').text()).not.toContain('使用中')
  })

  it('emits open when the name button is clicked', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await wrapper.get('button.pc__open').trigger('click')
    expect(wrapper.emitted('open')?.[0]).toEqual([project])
  })

  it('offers archive or restore from the menu and emits toggleArchive', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await openMenu(wrapper)
    const items = page.findAll('[role="menuitem"]')
    expect(items[0].text()).toBe('封存 Archive')
    await items[0].trigger('click')
    expect(wrapper.emitted('toggleArchive')?.[0]).toEqual([project])
  })

  it('labels restore for archived projects', async () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, archived: true } } })
    await openMenu(wrapper)
    expect(page.findAll('[role="menuitem"]')[0].text()).toBe('還原 Restore')
  })

  it('states that forgetting does not delete files', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await openMenu(wrapper)
    const forget = page.findAll('[role="menuitem"]')[1]
    expect(forget.text()).toBe('從清單移除（不刪除檔案） Remove from list (files kept)')
    await forget.trigger('click')
    expect(wrapper.emitted('forget')?.[0]).toEqual([project])
  })

  it('opens the menu on the body above every layer and focuses its first item', async () => {
    const wrapper = mount(ProjectCard, { props: { project }, attachTo: document.body })
    await openMenu(wrapper)
    await flushPromises()
    const menu = page.get('[role="menu"]')
    expect(menu.element.parentElement).toBe(document.body)
    expect(document.activeElement).toBe(page.findAll('[role="menuitem"]')[0]!.element)
  })

  it('closes the menu on a press outside it', async () => {
    const wrapper = mount(ProjectCard, { props: { project }, attachTo: document.body })
    await openMenu(wrapper)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(page.find('[role="menu"]').exists()).toBe(false)
  })

  it('closes the menu on Escape and hands focus back to the more button', async () => {
    const wrapper = mount(ProjectCard, { props: { project }, attachTo: document.body })
    await openMenu(wrapper)
    await flushPromises()
    await page.get('[role="menu"]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button[aria-label="更多動作 More actions"]').element)
  })

  it('renders a missing card without visible Missing text, and no open button', async () => {
    const missing = { ...project, missing: true }
    const wrapper = mount(ProjectCard, { props: { project: missing } })
    expect(wrapper.get('.pc__title').text()).not.toContain('找不到')
    expect(wrapper.find('.pc__missing').exists()).toBe(false)
    expect(wrapper.find('button.pc__open').exists()).toBe(false)
    await wrapper.findAll('.pc__actions button')[0].trigger('click')
    expect(wrapper.text()).toContain('重新定位 Locate')
    expect(wrapper.emitted('locate')?.[0]).toEqual([missing])
  })

  it('keeps both recovery actions on a missing card', () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, missing: true } } })
    expect(wrapper.findAll('.pc__actions button').map((b) => b.text())).toEqual([
      '重新定位 Locate',
      '從清單移除（不刪除檔案） Remove from list (files kept)',
    ])
  })

  it('uses a compact row in list mode and keeps the status dot there', () => {
    const wrapper = mount(ProjectCard, { props: { project, current: true, mode: 'list' } })
    expect(wrapper.classes()).toContain('pc--list')
    expect(wrapper.find('.pc__cover').exists()).toBe(true)
    expect(wrapper.findComponent(ImagePlaceholder).classes()).toContain('pc__cover--open')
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
  })

  it('takes card and list gaps and padding from spacing tokens', () => {
    expect(readRule('.pc')).toMatch(/gap:\s*var\(--space-2\)/)
    expect(readRule('.pc')).toMatch(/padding:\s*var\(--space-3\) var\(--space-4\)/)
    expect(readRule('.pc__top')).toMatch(/gap:\s*var\(--space-2\)/)
    expect(readRule('.pc__actions')).toMatch(/gap:\s*var\(--space-2\)/)
    expect(readRule('.pc--list')).toMatch(/gap:\s*0 var\(--space-4\)/)
    expect(readRule('.pc--list')).toMatch(/padding:\s*var\(--space-2\) var\(--space-3\)/)
  })

  it('grows the expanded cover in normal flow, so it cannot overlap the tags or actions', () => {
    expect(readRule('.pc__cover :deep(.nl-img-b)')).toMatch(/position:\s*relative/)
    expect(readRule('.pc__cover:focus-within')).toMatch(/width:\s*100%/)
    expect(readRule('.pc__cover:focus-within :deep(.nl-img-b)')).toMatch(/width:\s*100%/)
    expect(readRule('.pc__cover:focus-within :deep(.nl-img-b)')).not.toMatch(/position:\s*absolute/)
  })

  it('keeps the 12px dot out of a text line box so its center matches the PROJECT tag', () => {
    expect(readRule('.pc__cover :deep(.nl-img-b)')).toMatch(/display:\s*block/)
    expect(readRule('.pc__cover :deep(.nl-img-b)')).toMatch(/width:\s*12px;\s*height:\s*12px/)
    expect(readRule('.pc__top')).toMatch(/align-items:\s*center/)
    expect(readRule('.pc__tags .nl-tag')).toMatch(/line-height:\s*20px/)
  })

  it('stacks missing-card actions full width and lets long bilingual labels wrap inside the card', () => {
    expect(readRule('.pc__actions')).toMatch(/flex-direction:\s*column/)
    expect(readRule('.pc__actions')).toMatch(/min-width:\s*0/)
    expect(readRule('.pc__actions .nl-btn')).toMatch(/width:\s*100%/)
    expect(readRule('.pc__actions .nl-btn')).toMatch(/max-width:\s*100%/)
    expect(readRule('.pc__actions .nl-btn')).toMatch(/white-space:\s*normal/)
    expect(readRule('.pc__actions .nl-btn')).toMatch(/text-align:\s*start/)
  })

  it('keeps the full name in a tip, for a name cut short in a narrow list', () => {
    const long = { ...project, name: '舊燈塔與潮汐石守護者的最後一夜，以及之後的每一個早晨' }
    expect(mount(ProjectCard, { props: { project: long, mode: 'list' } }).get('.pc__open').attributes('title')).toBe(long.name)
    expect(mount(ProjectCard, { props: { project: { ...long, missing: true }, mode: 'list' } }).get('.pc__name').attributes('title')).toBe(long.name)
  })

  it('gives a narrow list row two lines: the name on one line, the counts and the date under it', () => {
    const collection = readFileSync(resolve(process.cwd(), 'src/components/projects/ProjectCollection.vue'), 'utf8')
    expect(collection).toMatch(/\.pc-list \{[^}]*container:\s*pc-list \/ inline-size/)
    const css = readFileSync(resolve(process.cwd(), 'src/components/projects/ProjectCard.vue'), 'utf8')
    const narrow = css.slice(css.indexOf('@container pc-list (max-width: 589px)'))
    expect(narrow).toMatch(/^@container/)
    expect(narrow).toMatch(/\.pc--list \.pc__title \{[^}]*grid-row:\s*1;/)
    expect(narrow).toMatch(/\.pc--list \.pc__facts \{[^}]*grid-row:\s*2;/)
    expect(narrow).toMatch(/\.pc--list \.pc__open,\s*\.pc--list \.pc__name \{[^}]*white-space:\s*nowrap[^}]*text-overflow:\s*ellipsis/)
    // A wide row keeps one line and lets a long name wrap, as before, but never below 9em.
    expect(readRule('.pc--list')).toMatch(/grid-template-columns:\s*auto minmax\(9em, 1fr\)/)
    expect(css.slice(0, css.indexOf('@container'))).not.toMatch(/\.pc--list \.pc__open/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/projects/ProjectCard.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
