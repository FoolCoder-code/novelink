import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { useFocusStatusShown } from './useFocusStatus'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('useFocusStatusShown', () => {
  it('follows the setting: always, only while a message shows, or never', () => {
    const settings = useSettingsStore()
    const toast = useToastStore()
    const shown = useFocusStatusShown()
    expect(settings.focusStatusBar).toBe('message')
    expect(shown.value).toBe(false)
    toast.push('Disk full')
    expect(shown.value).toBe(true)
    settings.focusStatusBar = 'never'
    expect(shown.value).toBe(false)
    toast.clear()
    settings.focusStatusBar = 'always'
    expect(shown.value).toBe(true)
  })
})
