import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import {
  archiveRegistryProject,
  deleteRegistryGroup,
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

/** Why the backend refused a group delete, in the current language. Other errors keep their text. */
function deleteRefusal(e: unknown): string {
  if (!isIpcError(e)) return messageOf(e)
  if (e.code === 'groupHasData') {
    return labelNow(
      `這些專案仍有只屬於群組的資料，請先移回專案：${e.message}`,
      `These projects still hold group-only data. Move it to the project first: ${e.message}`,
    )
  }
  if (e.code === 'groupInUse') {
    return labelNow('這個群組或它的成員專案正開在某個視窗，請先關閉再刪除。', 'This group, or a project of it, is open in a window. Close it first.')
  }
  if (e.code === 'groupFolderNested') {
    return labelNow('群組資料夾內還有其他專案，為保護資料不刪除。', 'The group folder holds other projects, so it is not deleted.')
  }
  if (e.code === 'notGroup') {
    return labelNow('群組資料夾無法開啟、不是群組資料庫，或是符號連結。', 'The group folder cannot be opened, is not a group database, or is a symlink.')
  }
  return e.message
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

  /** A refused delete shows one toast that says why. */
  async function deleteGroup(id: string) {
    try {
      await deleteRegistryGroup(id)
    } catch (e) {
      error.value = messageOf(e)
      useToastStore().push(deleteRefusal(e), 'error')
      return
    }
    await load()
  }

  return { projects, groups, loading, error, load, archive, forgetProject, forgetGroup, deleteGroup }
})
