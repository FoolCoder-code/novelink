import { defineStore } from 'pinia'
import { ref } from 'vue'
import { readStored, writeStored } from '@/stores/registryValue'

const AUTO_CHECK_KEY = 'autoCheckUpdates'

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

/** Update-check preference. Stored only; no update check runs yet. */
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
