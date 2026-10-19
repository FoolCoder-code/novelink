import { defineStore } from 'pinia'
import { computed, ref, type Ref } from 'vue'
import type { SnapshotSettings } from '@/api/snapshots'
import { labelNow } from '@/i18n/label'
import { readStored, writeStored } from '@/stores/registryValue'
import { useToastStore } from '@/stores/toast'

interface Range {
  min: number
  max: number
}

export const MERGE_WINDOW_RANGE: Range = { min: 1, max: 1440 }
export const RETENTION_RANGE: Range = { min: 1, max: 10000 }
const DEFAULT_MERGE_WINDOW = 30
const DEFAULT_RETENTION = 200

function isInRange(range: Range) {
  return (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max
}

/** Saves a whole number clamped into the range. Anything that is not a whole number keeps the old value. */
async function writeClamped(target: Ref<number>, key: string, value: number, range: Range): Promise<boolean> {
  if (!Number.isInteger(value)) {
    useToastStore().push(labelNow(`請輸入 ${range.min} 到 ${range.max} 的整數`, `Enter a whole number from ${range.min} to ${range.max}`))
    return false
  }
  await writeStored(target, key, Math.min(range.max, Math.max(range.min, value)))
  return true
}

/** Version history limits from the global settings, saved in app.db. Scene autosave reads `settings` on each save. */
export const useSnapshotSettingsStore = defineStore('snapshotSettings', () => {
  const mergeWindowMinutes = ref(DEFAULT_MERGE_WINDOW)
  const retention = ref(DEFAULT_RETENTION)
  const settings = computed<SnapshotSettings>(() => ({
    mergeWindowMinutes: mergeWindowMinutes.value,
    retention: retention.value,
  }))

  async function load() {
    mergeWindowMinutes.value = await readStored('snapshotMergeWindowMinutes', isInRange(MERGE_WINDOW_RANGE), DEFAULT_MERGE_WINDOW)
    retention.value = await readStored('snapshotRetention', isInRange(RETENTION_RANGE), DEFAULT_RETENTION)
  }

  const loaded = load()
  /** Waits for the first load, so a value saved early is not overwritten by it. */
  const setMergeWindowMinutes = async (value: number) => {
    await loaded
    return writeClamped(mergeWindowMinutes, 'snapshotMergeWindowMinutes', value, MERGE_WINDOW_RANGE)
  }
  const setRetention = async (value: number) => {
    await loaded
    return writeClamped(retention, 'snapshotRetention', value, RETENTION_RANGE)
  }

  return { mergeWindowMinutes, retention, settings, load, setMergeWindowMinutes, setRetention }
})
