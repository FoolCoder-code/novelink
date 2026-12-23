import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import { useToastStore } from '@/stores/toast'
import TimelineFoldSetting from './TimelineFoldSetting.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const commit = async (text: string) => {
  const wrapper = mount(TimelineFoldSetting)
  await wrapper.get('input').setValue(text)
  await wrapper.get('input').trigger('keydown', { key: 'Enter' })
  return wrapper
}

describe('TimelineFoldSetting', () => {
  it('shows the lane range, one unit by default, and saves a typed count', async () => {
    const wrapper = await commit('8')
    expect(wrapper.text()).toContain('軌道範圍')
    expect(useTimelineLayoutStore().laneUnits).toBe(8)
    expect(setSetting).toHaveBeenCalledWith('timelineLaneUnitsV1', '8')
  })

  it.each(['101', '-1', '2.5', ''])('keeps the old count for %j, marks the field and shows one message', async (text) => {
    const wrapper = await commit(text)
    expect(useTimelineLayoutStore().laneUnits).toBe(1)
    expect(setSetting).not.toHaveBeenCalled()
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.kind).toBe('error')
  })
})
