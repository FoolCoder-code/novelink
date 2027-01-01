import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import TimelineRowGapSwitch from './TimelineRowGapSwitch.vue'
import { tipText } from '@/bodyPopups'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')
const number = (w: ReturnType<typeof mount>) => w.get('input[type="number"]')
const slider = (w: ReturnType<typeof mount>) => w.get('input[type="range"]')

describe('TimelineRowGapSwitch', () => {
  it('renders the quick buttons in a labelled radiogroup, with the 10px default checked', () => {
    const wrapper = mount(TimelineRowGapSwitch)
    expect(radios(wrapper).map((r) => r.text())).toEqual(['0px', '4px', '10px', '16px'])
    expect(wrapper.get('[role="radiogroup"]').attributes('aria-labelledby')).toBeTruthy()
    expect(radios(wrapper)[2]!.attributes('aria-checked')).toBe('true')
    expect(radios(wrapper)[2]!.attributes('tabindex')).toBe('0')
  })

  it('selecting a quick button sets the store and saves the gap under the new key', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    await radios(wrapper)[3]!.trigger('click')
    expect(store.rowGap).toBe(16)
    expect(setSetting).toHaveBeenCalledWith('timelineRowGapV4', '16')
    expect(radios(wrapper)[3]!.attributes('aria-checked')).toBe('true')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    await radios(wrapper)[3]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.rowGap).toBe(0)
    await radios(wrapper)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.rowGap).toBe(16)
  })

  it('ignores keys that are not arrows', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    await radios(wrapper)[2]!.trigger('keydown', { key: 'Enter' })
    expect(useTimelineLayoutStore().rowGap).toBe(10)
  })

  it('commits a typed gap on Enter and keeps the input in step with the setting', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    await number(wrapper).setValue('14')
    await number(wrapper).trigger('keydown', { key: 'Enter' })
    expect(store.rowGap).toBe(14)
    expect(setSetting).toHaveBeenCalledWith('timelineRowGapV4', '14')
  })

  it('commits a typed gap on blur', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    await number(wrapper).setValue('7')
    await number(wrapper).trigger('blur')
    expect(useTimelineLayoutStore().rowGap).toBe(7)
  })

  it.each(['17', '-3', '2.5', ''])('keeps the old gap for %j, marks the field, and shows one status message', async (text) => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    const toast = useToastStore()
    await number(wrapper).setValue(text)
    await number(wrapper).trigger('keydown', { key: 'Enter' })
    expect(store.rowGap).toBe(10)
    expect(setSetting).not.toHaveBeenCalled()
    expect(number(wrapper).attributes('aria-invalid')).toBe('true')
    expect((number(wrapper).element as HTMLInputElement).value).toBe('10')
    expect(toast.current?.kind).toBe('error')
  })

  it('moves the gap with the slider as it changes', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    const store = useTimelineLayoutStore()
    const input = slider(wrapper)
    expect(input.attributes('max')).toBe('16')
    expect((input.element as HTMLInputElement).value).toBe('10')
    ;(input.element as HTMLInputElement).value = '12'
    await input.trigger('input')
    expect(store.rowGap).toBe(12)
    expect((number(wrapper).element as HTMLInputElement).value).toBe('12')
  })

  it('shows the explanation and a preview whose spacing follows the gap', async () => {
    const wrapper = mount(TimelineRowGapSwitch)
    expect(tipText(wrapper)).toContain('between')
    const preview = () => wrapper.get('.nl-row-gap__preview').element as HTMLElement
    expect(preview().style.gap).toBe('10px')
    await radios(wrapper)[0]!.trigger('click')
    expect(preview().style.gap).toBe('0px')
    await radios(wrapper)[1]!.trigger('click')
    expect(preview().style.gap).toBe('4px')
  })
})
