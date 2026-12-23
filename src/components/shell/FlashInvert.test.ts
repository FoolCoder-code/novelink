import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { useSettingsStore } from '@/stores/settings'
import FlashInvert from './FlashInvert.vue'

vi.mock('@/api/registry')

beforeEach(() => setActivePinia(createPinia()))

const mountFlash = (stamp: number | null) =>
  mount(FlashInvert, { props: { stamp, color: 'var(--success)' }, slots: { default: '<span role="status">已儲存</span>' } })

it('stays plain when it mounts with an old stamp, and inverts a hidden copy when the stamp changes', async () => {
  const wrapper = mountFlash(1)
  expect(wrapper.find('.nl-flash__over').exists()).toBe(false)
  await wrapper.setProps({ stamp: 2 })
  const over = wrapper.get('.nl-flash__over')
  expect(over.attributes('aria-hidden')).toBe('true')
  expect(over.classes()).toContain('is-gradual')
  expect(wrapper.findAll('[role="status"]')).toHaveLength(2)
  await over.trigger('animationend')
  expect(wrapper.find('.nl-flash__over').exists()).toBe(false)
})

it('turns back at once when the setting is off, and flashes again for each new stamp', async () => {
  useSettingsStore().flashGradual = false
  const wrapper = mountFlash(null)
  await wrapper.setProps({ stamp: 5 })
  const first = wrapper.get('.nl-flash__over').element
  expect(wrapper.get('.nl-flash__over').classes()).toContain('is-instant')
  await wrapper.setProps({ stamp: 6 })
  expect(wrapper.get('.nl-flash__over').element).not.toBe(first)
})

it('flashes when it mounts for a stamp that was just made, as 已儲存 does after 未儲存', () => {
  expect(mountFlash(Date.now()).find('.nl-flash__over').exists()).toBe(true)
  expect(mountFlash(null).find('.nl-flash__over').exists()).toBe(false)
})
