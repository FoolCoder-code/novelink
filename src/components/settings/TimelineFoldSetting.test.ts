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
  it('commits a typed count and saves it', async () => {
    await commit('8')
    expect(useTimelineLayoutStore().foldUnits).toBe(8)
    expect(setSetting).toHaveBeenCalledWith('timelineFoldUnitsV1', '8')
  })

  it.each(['101', '-1', '2.5', ''])('keeps the old count for %j, marks the field and shows one message', async (text) => {
    const wrapper = await commit(text)
    expect(useTimelineLayoutStore().foldUnits).toBe(3)
    expect(setSetting).not.toHaveBeenCalled()
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('as the lane height card, starts at one unit and saves its own count', async () => {
    const wrapper = mount(TimelineFoldSetting, { props: { kind: 'height' } })
    expect(wrapper.text()).toContain('軌道高度')
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('1')
    await wrapper.get('input').setValue('4')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(useTimelineLayoutStore().heightUnits).toBe(4)
    expect(useTimelineLayoutStore().foldUnits).toBe(3)
    expect(setSetting).toHaveBeenCalledWith('timelineHeightUnitsV1', '4')
  })
})
