import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import SnapshotSettings from './SnapshotSettings.vue'
import { tipText } from '@/bodyPopups'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

const mergeInput = (w: ReturnType<typeof mount>) => w.get('#snapshot-merge-window')
const retentionInput = (w: ReturnType<typeof mount>) => w.get('#snapshot-retention')

describe('SnapshotSettings', () => {
  it('shows the card with both fields at their defaults and the shared note', () => {
    const wrapper = mount(SnapshotSettings)
    expect(wrapper.text()).toContain('Version history')
    expect(mergeInput(wrapper).attributes('aria-label')).toContain('Max merge window (minutes)')
    expect((mergeInput(wrapper).element as HTMLInputElement).value).toBe('30')
    expect((retentionInput(wrapper).element as HTMLInputElement).value).toBe('200')
    expect(wrapper.text() + tipText(wrapper)).toContain('Manual snapshots are never merged and are deleted last')
  })

  it('commits a typed merge window on Enter', async () => {
    const wrapper = mount(SnapshotSettings)
    await mergeInput(wrapper).setValue('45')
    await mergeInput(wrapper).trigger('keydown', { key: 'Enter' })
    expect(useSnapshotSettingsStore().mergeWindowMinutes).toBe(45)
    expect(setSetting).toHaveBeenCalledWith('snapshotMergeWindowMinutes', '45')
  })

  it('commits a typed retention on blur', async () => {
    const wrapper = mount(SnapshotSettings)
    await retentionInput(wrapper).setValue('500')
    await retentionInput(wrapper).trigger('blur')
    expect(useSnapshotSettingsStore().retention).toBe(500)
    expect(setSetting).toHaveBeenCalledWith('snapshotRetention', '500')
  })

  it('shows the clamped value when the input is out of range', async () => {
    const wrapper = mount(SnapshotSettings)
    await mergeInput(wrapper).setValue('5000')
    await mergeInput(wrapper).trigger('keydown', { key: 'Enter' })
    expect(useSnapshotSettingsStore().mergeWindowMinutes).toBe(1440)
    expect((mergeInput(wrapper).element as HTMLInputElement).value).toBe('1440')
    expect(mergeInput(wrapper).attributes('aria-invalid')).toBe('false')
  })

  it.each(['', '2.5'])('keeps the old value for %j, marks the field, and shows one status message', async (text) => {
    const wrapper = mount(SnapshotSettings)
    const toast = useToastStore()
    await retentionInput(wrapper).setValue(text)
    await retentionInput(wrapper).trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(useSnapshotSettingsStore().retention).toBe(200)
    expect(setSetting).not.toHaveBeenCalled()
    expect(retentionInput(wrapper).attributes('aria-invalid')).toBe('true')
    expect((retentionInput(wrapper).element as HTMLInputElement).value).toBe('200')
    expect(toast.current?.kind).toBe('error')
  })
})
