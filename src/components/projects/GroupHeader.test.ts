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

  it('shows the Missing badge and recovery actions instead of navigation when the folder is gone', async () => {
    const wrapper = mount(GroupHeader, { props: { group: { ...group, missing: true }, count: 2 } })
    expect(wrapper.text()).toContain('找不到 Missing')
    expect(wrapper.findAll('button').map((b) => b.text())).toEqual([
      '重新定位 Locate',
      '從清單移除（不刪除檔案） Remove from list (files kept)',
    ])
    await wrapper.findAll('button')[0].trigger('click')
    await wrapper.findAll('button')[1].trigger('click')
    expect(wrapper.emitted('locate')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('forget')).toEqual([[{ ...group, missing: true }]])
    expect(wrapper.emitted('navigate')).toBeUndefined()
  })

  it('omits the Missing badge for a group that is present', () => {
    const wrapper = mount(GroupHeader, { props: { group, count: 2 } })
    expect(wrapper.text()).not.toContain('找不到')
  })
})
