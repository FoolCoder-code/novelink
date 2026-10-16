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

  async function openProject(folder: string) {
    if (!(await useDirtyStore().confirmDiscard())) return
    info.value = await openProjectSession(folder)
  }

  async function openGroup(folder: string) {
    if (!(await useDirtyStore().confirmDiscard())) return
    info.value = await openGroupSession(folder)
  }

  async function createProject(
    folder: string,
    name: string,
    groupFolder: string | null,
    template: ProjectTemplate,
  ) {
    if (!(await useDirtyStore().confirmDiscard())) return
    info.value = await createProjectSession(folder, name, groupFolder, template)
  }

  async function createGroup(folder: string, name: string) {
    if (!(await useDirtyStore().confirmDiscard())) return
    info.value = await createGroupSession(folder, name)
  }

  async function close() {
    if (!(await useDirtyStore().confirmDiscard())) return
    await closeSession()
    info.value = null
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
