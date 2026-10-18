import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import SettingsCard from './SettingsCard.vue'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  localStorage.setItem('novelink.secondaryLanguage', 'en')
})

describe('SettingsCard', () => {
  it('shows the not-active note only when asked', () => {
    const plain = mount(SettingsCard, { props: { title: 'T', headingId: 'h-plain' } })
    expect(plain.text()).not.toContain('尚未啟用')
    const inactive = mount(SettingsCard, { props: { title: 'T', headingId: 'h-off', notActive: true } })
    expect(inactive.text()).toContain('尚未啟用 Not active yet')
  })
})
