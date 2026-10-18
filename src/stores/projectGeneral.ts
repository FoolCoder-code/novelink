import { defineStore } from 'pinia'
import { ref } from 'vue'
import { PROJECT_GENERAL_EMPTY, getProjectGeneral, setProjectGeneral, type ProjectGeneral } from '@/api/projectGeneral'

/** The general settings as the backend last stored them. Every write replaces them with the backend's answer. */
export const useProjectGeneralStore = defineStore('projectGeneral', () => {
  const saved = ref<ProjectGeneral>({ ...PROJECT_GENERAL_EMPTY })

  async function load(): Promise<ProjectGeneral> {
    saved.value = await getProjectGeneral()
    return saved.value
  }

  async function save(next: ProjectGeneral): Promise<ProjectGeneral> {
    saved.value = await setProjectGeneral(next)
    return saved.value
  }

  return { saved, load, save }
})
