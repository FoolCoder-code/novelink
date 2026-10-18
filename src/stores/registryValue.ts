import type { Ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

/** Reads a JSON value from the registry; anything missing, unparsable or invalid falls back. */
export async function readStored<T>(key: string, isValid: (value: unknown) => value is T, fallback: T): Promise<T> {
  try {
    const raw = await getSetting(key)
    if (typeof raw !== 'string') return fallback
    const parsed: unknown = JSON.parse(raw)
    return isValid(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
}

/** Updates the ref at once, then saves; a failed save restores the previous value and shows one toast. */
export async function writeStored<T>(target: Ref<T>, key: string, value: T) {
  const previous = target.value
  target.value = value
  try {
    await setSetting(key, JSON.stringify(value))
  } catch (error) {
    target.value = previous
    useToastStore().pushError(error)
  }
}
