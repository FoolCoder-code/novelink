import { defineStore } from 'pinia'
import { ref } from 'vue'
import { readStored, writeStored } from '@/stores/registryValue'

const AUTO_CHECK_KEY = 'autoCheckUpdates'

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

/** Whether the app looks for a new version once after it starts. `useAppUpdateStore` does the looking. */
export const useFileUpdatesStore = defineStore('fileUpdates', () => {
  const autoCheck = ref(true)

  async function load() {
    autoCheck.value = await readStored(AUTO_CHECK_KEY, isBoolean, true)
  }

  function setAutoCheck(value: boolean) {
    return writeStored(autoCheck, AUTO_CHECK_KEY, value)
  }

  return { autoCheck, load, setAutoCheck }
})
