import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GroupRecord } from '@/api/registry'
import GroupHeader from './GroupHeader.vue'

// The menu opens on the body, outside the header, so every header is unmounted after its test.
const page = new DOMWrapper(document.body)
enableAutoUnmount(afterEach)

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
  it('shows the name and project count', () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(wrapper.get('h2').text()).toBe('灰港宇宙')
    expect(wrapper.text()).not.toContain('GROUP')
    expect(wrapper.text()).toContain('2 專案')
  })

  const MORE = '[aria-label="更多動作 More actions"]'
  const items = (_wrapper?: ReturnType<typeof mount>) => page.findAll('[role="menu"] [role="group"] [role="menuitem"]')
  const item = (wrapper: ReturnType<typeof mount>, text: string) => items(wrapper).find((b) => b.text() === text)!

  it('keeps only the more-actions button in the header, with no coloured text buttons', () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(wrapper.findAll('nav button').map((b) => b.attributes('aria-label'))).toEqual(['更多動作 More actions'])
    expect(readRule('.gh__actions .nl-btn')).toBe('')
  })

  it('lists the group-level actions, then the project-level ones, as a tree', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(page.find('[role="menu"]').exists()).toBe(false)
    await wrapper.get(MORE).trigger('click')
    const heads = page.findAll('.nl-fmenu__head')
    expect(heads.map((h) => h.text())).toEqual(['群組 Group', '專案 Project'])
    expect(page.findAll('[role="menu"] [role="group"]').map((g) => g.findAll('[role="menuitem"]').map((b) => b.text()))).toEqual([
      [
        '設定庫 DB',
        '時間軸 Timeline',
        '設定 Settings',
        '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)',
        '刪除群組 Delete group',
      ],
      ['新增專案 New project'],
    ])
    await heads[1].trigger('click')
    expect(page.findAll('[role="menu"] [role="group"]')).toHaveLength(1)
  })

  it('emits the matching target for each navigation item and closes the menu', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    for (const name of ['設定庫 DB', '時間軸 Timeline', '設定 Settings']) {
      await wrapper.get(MORE).trigger('click')
      await item(wrapper, name).trigger('click')
    }
    expect(wrapper.emitted('navigate')).toEqual([['db'], ['timeline'], ['settings']])
    expect(page.find('[role="menu"]').exists()).toBe(false)
  })

  it('emits create for the group from the project branch', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    await wrapper.get(MORE).trigger('click')
    await item(wrapper, '新增專案 New project').trigger('click')
    expect(wrapper.emitted('create')).toEqual([[group]])
  })

  it('shows recovery actions instead of navigation when the folder is gone', async () => {
    const wrapper = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2 } })
    await wrapper.get(MORE).trigger('click')
    expect(items(wrapper).map((b) => b.text())).toEqual([
      '重新定位 Locate',
      '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)',
    ])
    await item(wrapper, '重新定位 Locate').trigger('click')
    await wrapper.get(MORE).trigger('click')
    await items(wrapper)[1].trigger('click')
    expect(wrapper.emitted('locate')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('forget')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('navigate')).toBeUndefined()
  })

  it('emits forget and delete', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    await wrapper.get(MORE).trigger('click')
    await items(wrapper)[3].trigger('click')
    await wrapper.get(MORE).trigger('click')
    await items(wrapper)[4].trigger('click')
    expect(wrapper.emitted('forget')).toEqual([[group]])
    expect(wrapper.emitted('delete')).toEqual([[group]])

  })

  it('keeps delete reachable while the group is in use, dimmed, with its reason, and never runs it', async () => {
    const busy = mount(GroupHeader, { props: { group, count: 2, open: true }, attachTo: document.body })
    await busy.get(MORE).trigger('click')
    await flushPromises()
    const del = items(busy)[4]!
    expect(del.attributes('disabled')).toBeUndefined()
    expect(del.attributes('aria-disabled')).toBe('true')
    expect(document.getElementById(del.attributes('aria-describedby')!)?.textContent).toBe('群組開啟中，關閉後才能刪除 Close the group before deleting it')
    ;(items(busy)[3]!.element as HTMLElement).focus()
    await page.get('[role="menu"]').trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(del.element)
    await del.trigger('click')
    expect(busy.emitted('delete')).toBeUndefined()
  })

  it('opens the menu on the body and focuses its first item', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 }, attachTo: document.body })
    await wrapper.get(MORE).trigger('click')
    await flushPromises()
    expect(page.get('[role="menu"]').element.parentElement).toBe(document.body)
    expect(document.activeElement).toBe(page.get('.nl-fmenu__head').element)
  })

  it('closes the more-actions menu on Escape', async () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    await wrapper.get(MORE).trigger('click')
    await page.get('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(page.find('[role="menu"]').exists()).toBe(false)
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

  it('centers the folder icon as a flex box, not an inline box', () => {
    expect(readRule('.gh')).toMatch(/align-items:\s*center/)
    expect(readRule('.gh__icon')).toMatch(/display:\s*flex/)
    expect(readRule('.gh__icon')).not.toMatch(/inline-flex/)
  })

  it('lets long bilingual names ellipsize and the action row wrap below the header', () => {
    expect(readRule('.gh')).toMatch(/flex-wrap:\s*wrap/)
    expect(readRule('.gh__name')).toMatch(/min-width:\s*0/)
    expect(readRule('.gh__name')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.gh__count')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.gh__actions')).toMatch(/min-width:\s*0/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/projects/GroupHeader.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
