import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { useToastStore } from '@/stores/toast'
import {
  archiveRegistryProject,
  forgetRegistryGroup,
  forgetRegistryProject,
  listRegistryGroups,
  listRegistryProjects,
  type GroupRecord,
  type ProjectRecord,
} from '@/api/registry'

export function messageOf(e: unknown): string {
  return isIpcError(e) ? e.message : String(e)
}

export const useRegistryStore = defineStore('registry', () => {
  const projects = ref<ProjectRecord[]>([])
  const groups = ref<GroupRecord[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function load() {
    loading.value = true
    error.value = null
    try {
      const [p, g] = await Promise.all([listRegistryProjects(), listRegistryGroups()])
      projects.value = p
      groups.value = g
    } catch (e) {
      error.value = messageOf(e)
      useToastStore().pushError(e)
    } finally {
      loading.value = false
    }
  }

  async function mutate(action: () => Promise<void>) {
    try {
      await action()
    } catch (e) {
      error.value = messageOf(e)
      useToastStore().pushError(e)
      return
    }
    await load()
  }

  function archive(id: string, archived: boolean) {
    return mutate(() => archiveRegistryProject(id, archived))
  }

  function forgetProject(id: string) {
    return mutate(() => forgetRegistryProject(id))
  }

  function forgetGroup(id: string) {
    return mutate(() => forgetRegistryGroup(id))
  }

  return { projects, groups, loading, error, load, archive, forgetProject, forgetGroup }
})
