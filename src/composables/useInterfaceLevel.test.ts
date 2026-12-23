import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import InterfaceLevelSettings from '@/components/settings/InterfaceLevelSettings.vue'
import { useSettingsStore } from '@/stores/settings'
import { useInterfaceLevel } from './useInterfaceLevel'

vi.mock('@/api/registry')
vi.mock('@tauri-apps/api/path', () => ({ documentDir: vi.fn(async () => ''), homeDir: vi.fn(async () => '') }))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('useInterfaceLevel', () => {
  it('leaves out more with each level', () => {
    const settings = useSettingsStore()
    const level = useInterfaceLevel()
    const seen = (['full', 'tidy', 'simple', 'minimal'] as const).map((name) => {
      settings.interfaceLevel = name
      return [level.tidy.value, level.simple.value, level.minimal.value]
    })
    expect(seen).toEqual([[false, false, false], [true, false, false], [true, true, false], [true, true, true]])
  })

  it('shows everything when nothing or something unknown is stored', async () => {
    const settings = useSettingsStore()
    for (const [stored, level] of [[null, 'full'], ['"later"', 'full'], ['"simple"', 'simple']] as const) {
      vi.mocked(getSetting).mockImplementation(async (key) => (key === 'interfaceLevel' ? stored : null))
      await settings.load()
      expect(settings.interfaceLevel).toBe(level)
    }
  })
})

it('offers the levels and stores the pick, and nothing else', async () => {
  const wrapper = mount(InterfaceLevelSettings)
  const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]')
  expect(radios.map((r) => r.element.checked)).toEqual([true, false, false, false])
  await radios[2]!.setValue()
  expect(vi.mocked(setSetting).mock.calls).toEqual([['interfaceLevel', '"simple"']])
})
