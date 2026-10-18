import { defineStore } from 'pinia'
import { ref } from 'vue'
import { PROJECT_META_EMPTY, getProjectMeta, setProjectMeta, type ProjectMeta } from '@/api/projectMeta'

/** The metadata as the backend last stored it. Every write replaces it with the backend's answer. */
export const useProjectMetadataStore = defineStore('projectMetadata', () => {
  const saved = ref<ProjectMeta>({ ...PROJECT_META_EMPTY, subjects: [] })

  async function load(): Promise<ProjectMeta> {
    saved.value = await getProjectMeta()
    return saved.value
  }

  async function save(next: ProjectMeta): Promise<ProjectMeta> {
    saved.value = await setProjectMeta(next)
    return saved.value
  }

  return { saved, load, save }
})
