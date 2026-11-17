import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
    expect(tag.attributes('data-ui')).toBe('tag')
  })

  it('shows the state once, with a status mark, and no extra dot next to the tag', () => {
    const wrapper = mount(ProjectCard, { props: { project, current: true } })
    expect(wrapper.find('.pc__dot').exists()).toBe(false)
    expect(wrapper.find('.pc__dot--open').exists()).toBe(false)
    expect(wrapper.find('.pc__tags').text()).toBe('PROJECT')
    expect(wrapper.get('[data-ui="status"]').attributes('data-state')).toBe('open')
  })

  it('names the state for each status', () => {
    const named = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-ui="status"]').attributes('aria-label')
    expect(named(mount(ProjectCard, { props: { project } }))).toBe('未開啟 Not open')
    expect(named(mount(ProjectCard, { props: { project, current: true } }))).toBe('使用中 In use')
    expect(named(mount(ProjectCard, { props: { project: { ...project, missing: true } } }))).toBe('找不到 Missing')
  })

  it('treats a missing project as missing even when it is marked current', () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, missing: true }, current: true } })
    expect(wrapper.get('[data-ui="status"]').attributes('data-state')).toBe('missing')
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
    expect(wrapper.get('[data-ui="status"]').attributes('data-state')).toBe('open')
  })

  it('gives both missing-card actions the secondary button class', () => {
    const missing = mount(ProjectCard, { props: { project: { ...project, missing: true } } })
    const buttons = missing.findAll('.pc__actions button')
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect(button.attributes('data-ui')).toBe('button:secondary')
  })

})
