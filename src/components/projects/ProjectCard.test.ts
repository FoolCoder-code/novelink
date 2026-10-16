import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { ProjectRecord } from '@/api/registry'
import ProjectCard from './ProjectCard.vue'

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
  it('shows name, counts with a dash for null, and the last-opened text', () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    expect(wrapper.text()).toContain('灰港之夜')
    expect(wrapper.text()).toContain('38,210 字 · — 條目')
    expect(wrapper.text()).toContain('今天 09:12')
  })

  it('shows the current tag only when current is set', () => {
    expect(mount(ProjectCard, { props: { project } }).text()).not.toContain('目前開啟')
    expect(mount(ProjectCard, { props: { project, current: true } }).text()).toContain('目前開啟')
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
    expect(items[0].text()).toBe('封存')
    await items[0].trigger('click')
    expect(wrapper.emitted('toggleArchive')?.[0]).toEqual([project])
  })

  it('labels restore for archived projects', async () => {
    const wrapper = mount(ProjectCard, { props: { project: { ...project, archived: true } } })
    await openMenu(wrapper)
    expect(wrapper.findAll('[role="menuitem"]')[0].text()).toBe('還原')
  })

  it('states that forgetting does not delete files', async () => {
    const wrapper = mount(ProjectCard, { props: { project } })
    await openMenu(wrapper)
    const forget = wrapper.findAll('[role="menuitem"]')[1]
    expect(forget.text()).toBe('從清單移除（不刪除檔案）')
    await forget.trigger('click')
    expect(wrapper.emitted('forget')?.[0]).toEqual([project])
  })

  it('renders a missing card as a text badge with locate and forget, and no open button', async () => {
    const missing = { ...project, missing: true }
    const wrapper = mount(ProjectCard, { props: { project: missing } })
    expect(wrapper.text()).toContain('找不到 Missing')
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
})
