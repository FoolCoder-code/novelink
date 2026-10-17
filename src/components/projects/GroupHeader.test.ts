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
})
