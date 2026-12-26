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
    const [designs, packings, merges] = wrapper.findAll('[role="radiogroup"]')
    expect(designs!.find('[aria-checked="true"]').text()).toContain('核心＋標籤')
    expect(packings!.find('[aria-checked="true"]').text()).toContain('堆疊成多列')
    expect(merges!.find('[aria-checked="true"]').text()).toContain('I 字')
    await designs!.findAll('[role="radio"]')[2]!.trigger('click')
    await packings!.findAll('[role="radio"]')[1]!.trigger('click')
    await merges!.findAll('[role="radio"]')[1]!.trigger('click')
    expect(useTimelineLayoutStore().style).toEqual({ design: 'card', crowding: 'time', grouping: 'chip' })
    expect(setSetting).toHaveBeenCalledWith('timelineGroupingV1', '"chip"')
    expect(setSetting).toHaveBeenCalledWith('timelineEventDesignV1', '"card"')
    expect(setSetting).toHaveBeenCalledWith('timelineCrowdingV1', '"time"')
  })

  it('reads the saved choices and ignores unknown ones', async () => {
    const saved: Record<string, string> = { timelineEventDesignV1: '"triangle"', timelineCrowdingV1: '"sideways"', timelineGroupingV1: '"off"' }
    vi.mocked(getSetting).mockImplementation(async (key) => saved[key] ?? null)
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.style).toEqual({ design: 'triangle', crowding: 'stack', grouping: 'off' })
  })

  it('saves the short-core fill and the deeper tint, and dims both in the card design', async () => {
    const wrapper = mount(TimelineEventStyleSetting)
    const store = useTimelineLayoutStore()
    const fills = wrapper.findAll('[role="radiogroup"]')[3]!
    expect(fills.find('[aria-checked="true"]').text()).toContain('只留兩端')
    await fills.findAll('[role="radio"]')[1]!.trigger('click')
    await wrapper.find('#timeline-deep-tint').trigger('click')
    expect(store.coreFill).toBe('solid')
    expect(store.deepTint).toBe(true)
    expect(setSetting).toHaveBeenCalledWith('timelineCoreFillV1', '"solid"')
    expect(setSetting).toHaveBeenCalledWith('timelineDeepTintV1', 'true')
    await store.setEventDesign('card')
    await wrapper.vm.$nextTick()
    expect(fills.attributes('aria-disabled')).toBe('true')
    expect(wrapper.find('#timeline-deep-tint').attributes('aria-disabled')).toBe('true')
  })

  it('reads a saved fill and tint, and ignores unknown ones', async () => {
    const saved: Record<string, string> = { timelineCoreFillV1: '"outline"', timelineDeepTintV1: '"yes"' }
    vi.mocked(getSetting).mockImplementation(async (key) => saved[key] ?? null)
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.coreFill).toBe('outline')
    expect(store.deepTint).toBe(false)
  })

  it('saves how links pass a name beside them, reads it back, and dims it in the card design', async () => {
    const wrapper = mount(TimelineEventStyleSetting)
    const store = useTimelineLayoutStore()
    const byName = wrapper.findAll('[role="radiogroup"]')[4]!
    expect(byName.find('[aria-checked="true"]').text()).toContain('名稱讓開')
    await byName.findAll('[role="radio"]')[1]!.trigger('click')
    expect(store.linkByName).toBe('behind')
    expect(setSetting).toHaveBeenCalledWith('timelineLinkByNameV1', '"behind"')
    await store.setEventDesign('card')
    await wrapper.vm.$nextTick()
    expect(byName.attributes('aria-disabled')).toBe('true')
    setActivePinia(createPinia())
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineLinkByNameV1' ? '"behind"' : null))
    const fresh = useTimelineLayoutStore()
    await fresh.load()
    expect(fresh.linkByName).toBe('behind')
  })
})
