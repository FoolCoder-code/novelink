import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import {
  closeSession,
  createGroupSession,
  createProjectSession,
  openGroupSession,
  openProjectSession,
  sessionInfo,
  type ProjectTemplate,
  type SessionInfo,
} from '@/api/session'
import { useDirtyStore } from '@/stores/dirty'
import type { NavScope } from '@/shell/navigation'

export const useSessionStore = defineStore('session', () => {
  const info = ref<SessionInfo | null>(null)
  const hydrated = ref(false)
  let pending: Promise<void> | null = null

  const kind = computed(() => info.value?.kind ?? null)
  const scope = computed<NavScope>(() => (kind.value === 'group' ? 'group' : 'project'))
  const hasSession = computed(() => info.value !== null)
  const title = computed(() => info.value?.name)

  function hydrate(): Promise<void> {
    if (pending) return pending
    pending = (async () => {
      try {
        info.value = await sessionInfo()
      } catch (e) {
        if (!isIpcError(e) || e.code !== 'noSession') throw e
        info.value = null
      }
      hydrated.value = true
    })().finally(() => {
      pending = null
    })
    return pending
  }

  function ensureHydrated(): Promise<void> {
    return hydrated.value ? Promise.resolve() : hydrate()
  }

  // Resolves false when the user cancels the unsaved-changes dialog.
  async function openProject(folder: string): Promise<boolean> {
    if (!(await useDirtyStore().confirmDiscard())) return false
    info.value = await openProjectSession(folder)
    return true
  }

  async function openGroup(folder: string): Promise<boolean> {
    if (!(await useDirtyStore().confirmDiscard())) return false
    info.value = await openGroupSession(folder)
    return true
  }

  // With open false the window's session is kept and no unsaved-changes check runs.
  async function createProject(
    folder: string,
    name: string,
    groupFolder: string | null,
    template: ProjectTemplate,
    open = true,
  ): Promise<boolean> {
    if (open && !(await useDirtyStore().confirmDiscard())) return false
    const created = await createProjectSession(folder, name, groupFolder, template, open)
    if (open) info.value = created
    return true
  }

  async function createGroup(folder: string, name: string, open = true): Promise<boolean> {
    if (open && !(await useDirtyStore().confirmDiscard())) return false
    const created = await createGroupSession(folder, name, open)
    if (open) info.value = created
    return true
  }

  async function close(): Promise<boolean> {
    if (!(await useDirtyStore().confirmDiscard())) return false
    await closeSession()
    info.value = null
    return true
  }

  return {
    info,
    hydrated,
    kind,
    scope,
    hasSession,
    title,
    hydrate,
    ensureHydrated,
    openProject,
    openGroup,
    createProject,
    createGroup,
    close,
  }
})
