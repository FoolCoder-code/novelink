import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import TimelineRowGapSwitch from './TimelineRowGapSwitch.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')

describe('TimelineRowGapSwitch', () => {
  it('renders one radio per gap in a labelled radiogroup, with the default checked', () => {
    const wrapper = mount(TimelineRowGapSwitch)
    expect(radios(wrapper).map((r) => r.text())).toEqual(['2px', '48px', '52px', '56px', '60px', '64px', '72px', '80px'])
    expect(wrapper.get('[role="radiogroup"]').attributes('aria-labelledby')).toBeTruthy()
    expect(radios(wrapper)[3]!.attributes('aria-checked')).toBe('true')
    expect(radios(wrapper)[3]!.attributes('tabindex')).toBe('0')
  })

  it('selecting an option sets the store and saves it', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    await radios(wrapper)[5]!.trigger('click')
    expect(store.rowPitch).toBe(64)
    expect(setSetting).toHaveBeenCalledWith('timelineRowPitchV3', '64')
    expect(radios(wrapper)[5]!.attributes('aria-checked')).toBe('true')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    await radios(wrapper)[7]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.rowPitch).toBe(30)
    await radios(wrapper)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.rowPitch).toBe(80)
  })

  it('ignores keys that are not arrows', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    await radios(wrapper)[2]!.trigger('keydown', { key: 'Enter' })
    expect(useTimelineLayoutStore().rowPitch).toBe(56)
  })

  it('shows the explanation and a preview whose spacing follows the choice', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    expect(wrapper.get('.nl-row-gap__note').text()).toContain('起點')
    const preview = () => wrapper.get('.nl-row-gap__preview').element as HTMLElement
    expect(preview().style.gap).toBe('28px')
    await radios(wrapper)[0]!.trigger('click')
    expect(preview().style.gap).toBe('2px')
    await radios(wrapper)[5]!.trigger('click')
    expect(preview().style.gap).toBe('36px')
  })
})
