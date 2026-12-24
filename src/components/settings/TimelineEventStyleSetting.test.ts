import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import TimelineEventStyleSetting from './TimelineEventStyleSetting.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('TimelineEventStyleSetting', () => {
  it('starts on core and tag, stacked, and saves each choice', async () => {
    const wrapper = mount(TimelineEventStyleSetting)
    const [designs, packings] = wrapper.findAll('[role="radiogroup"]')
    expect(designs!.find('[aria-checked="true"]').text()).toContain('核心＋標籤')
    expect(packings!.find('[aria-checked="true"]').text()).toContain('堆疊成多列')
    await designs!.findAll('[role="radio"]')[2]!.trigger('click')
    await packings!.findAll('[role="radio"]')[1]!.trigger('click')
    expect(useTimelineLayoutStore().style).toEqual({ design: 'card', crowding: 'time' })
    expect(setSetting).toHaveBeenCalledWith('timelineEventDesignV1', '"card"')
    expect(setSetting).toHaveBeenCalledWith('timelineCrowdingV1', '"time"')
  })

  it('reads the saved choices and ignores unknown ones', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineEventDesignV1' ? '"triangle"' : key === 'timelineCrowdingV1' ? '"sideways"' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.style).toEqual({ design: 'triangle', crowding: 'stack' })
  })
})
