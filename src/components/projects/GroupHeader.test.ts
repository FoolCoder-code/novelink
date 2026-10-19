import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupRecord } from '@/api/registry'
import GroupHeader from './GroupHeader.vue'

beforeEach(() => {
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

const group: GroupRecord = {
  id: 'g1',
  path: '/g/world',
  name: '灰港宇宙',
  lastOpened: 1,
  projectCount: 2,
  missing: false,
}

describe('GroupHeader', () => {
  it('shows the name, GROUP tag and project count', () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(wrapper.get('h2').text()).toBe('灰港宇宙')
    expect(wrapper.text()).toContain('GROUP')
    expect(wrapper.text()).toContain('2 專案')
  })

  it('marks the header with a boxed GROUP tag', () => {
    const tag = mount(GroupHeader, { props: { group, count: 2 } }).get('.gh__tag')
    expect(tag.text()).toBe('GROUP')
    expect(tag.classes()).toContain('nl-tag')
  })

  it('emits the matching target for each action', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    const byText = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!
    await byText('設定庫 DB').trigger('click')
    await byText('時間軸 Timeline').trigger('click')
    await byText('設定 Settings').trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([['db'], ['timeline'], ['settings']])
  })

  it('shows recovery actions instead of navigation when the folder is gone', async () => {
    const wrapper = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2 } })
    expect(wrapper.findAll('button').map((b) => b.text())).toEqual([
      '重新定位 Locate',
      '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)',
      '⋯',
    ])
    await wrapper.findAll('button')[0].trigger('click')
    await wrapper.findAll('button')[1].trigger('click')
    expect(wrapper.emitted('locate')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('forget')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('navigate')).toBeUndefined()
  })

  it('offers removing a healthy group from the more-actions menu and emits forget', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    await wrapper.get('[aria-label="更多動作 More actions"]').trigger('click')
    const item = wrapper.get('[role="menuitem"]')
    expect(item.text()).toBe('從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)')
    await item.trigger('click')
    expect(wrapper.emitted('forget')).toEqual([[group]])
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  })

  it('offers deleting a healthy group after removing it from the list, and emits delete', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    await wrapper.get('[aria-label="更多動作 More actions"]').trigger('click')
    const items = wrapper.findAll('[role="menuitem"]')
    expect(items.map((b) => b.text())).toEqual([
      '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)',
      '刪除群組 Delete group',
    ])
    await items[1].trigger('click')
    expect(wrapper.emitted('delete')).toEqual([[group]])
    expect(wrapper.emitted('forget')).toBeUndefined()
  })

  it('disables deleting while the group is in use, and hides it when the folder is missing', async () => {
    const busy = mount(GroupHeader, { props: { group, count: 2, open: true } })
    await busy.get('[aria-label="更多動作 More actions"]').trigger('click')
    expect(busy.findAll('[role="menuitem"]')[1].attributes('disabled')).toBeDefined()

    const gone = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2 } })
    await gone.get('[aria-label="更多動作 More actions"]').trigger('click')
    expect(gone.findAll('[role="menuitem"]').map((b) => b.text())).toEqual([
      '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)',
    ])
  })

  it('closes the more-actions menu on Escape', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    await wrapper.get('[aria-label="更多動作 More actions"]').trigger('click')
    await wrapper.get('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    expect(wrapper.emitted('forget')).toBeUndefined()
  })

  it('shows no Missing text for a group that is missing, only the red folder icon', () => {
    const wrapper = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2 } })
    expect(wrapper.text()).not.toContain('找不到')
    const icon = wrapper.get('.gh__icon')
    expect(icon.attributes('aria-label')).toBe('找不到 Missing')
    expect(icon.attributes('title')).toBe('找不到 Missing')
    expect(icon.classes()).toContain('gh__icon--missing')
    expect(readRule('.gh__icon--missing')).toMatch(/color:\s*var\(--danger\)/)
  })

  it('leaves the folder icon neutral when the group is not attached to the open session', () => {
    const icon = mount(GroupHeader, { props: { group, count: 2 } }).get('.gh__icon')
    expect(icon.attributes('aria-label')).toBe('未開啟 Not open')
    expect(icon.classes()).toContain('gh__icon--closed')
    expect(readRule('.gh__icon')).toMatch(/color:\s*var\(--ink-muted\)/)
  })

  it('colors the folder icon green when the group is attached to the open session', () => {
    const icon = mount(GroupHeader, { props: { group, count: 2, open: true } }).get('.gh__icon')
    expect(icon.attributes('aria-label')).toBe('使用中 In use')
    expect(icon.classes()).toContain('gh__icon--open')
    expect(readRule('.gh__icon--open')).toMatch(/color:\s*var\(--success\)/)
  })

  it('does not show the open state for a missing group', () => {
    const icon = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2, open: true } }).get('.gh__icon')
    expect(icon.classes()).toContain('gh__icon--missing')
    expect(icon.classes()).not.toContain('gh__icon--open')
  })

  it('centers the folder icon on the GROUP tag as a flex box, not an inline box', () => {
    expect(readRule('.gh')).toMatch(/align-items:\s*center/)
    expect(readRule('.gh__icon')).toMatch(/display:\s*flex/)
    expect(readRule('.gh__icon')).not.toMatch(/inline-flex/)
    expect(readRule('.gh__tag')).not.toMatch(/margin/)
  })

  it('lets long bilingual names ellipsize and the action row wrap below the header', () => {
    expect(readRule('.gh')).toMatch(/flex-wrap:\s*wrap/)
    expect(readRule('.gh__name')).toMatch(/min-width:\s*0/)
    expect(readRule('.gh__name')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.gh__count')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.gh__actions')).toMatch(/min-width:\s*0/)
    expect(readRule('.gh__actions .nl-btn')).toMatch(/white-space:\s*normal/)
    expect(readRule('.gh__actions .nl-btn')).toMatch(/max-width:\s*100%/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/projects/GroupHeader.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
