import { ref } from 'vue'

/** Epoch milliseconds of the last successful write this run, or null before the first one. */
export const lastSavedAt = ref<number | null>(null)

/** Stamps the time once the write succeeds and passes its result through. */
export function recordSaved<T>(write: Promise<T>): Promise<T> {
  return write.then((value) => {
    lastSavedAt.value = Date.now()
    return value
  })
}

export function resetSaveStamp() {
  lastSavedAt.value = null
}
