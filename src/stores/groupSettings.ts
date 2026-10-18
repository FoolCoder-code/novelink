import { defineStore } from 'pinia'
import { ref } from 'vue'
import { GROUP_SETTINGS_EMPTY, getGroupSettings, setGroupSettings, type GroupFields, type GroupSettings } from '@/api/groupSettings'

/** The group settings as the backend last stored them. Every write replaces them with the backend's answer. */
export const useGroupSettingsStore = defineStore('groupSettings', () => {
  const saved = ref<GroupSettings>({ ...GROUP_SETTINGS_EMPTY, members: [] })

  async function load(): Promise<GroupSettings> {
    saved.value = await getGroupSettings()
    return saved.value
  }

  async function save(next: GroupFields): Promise<GroupSettings> {
    saved.value = await setGroupSettings(next)
    return saved.value
  }

  return { saved, load, save }
})
