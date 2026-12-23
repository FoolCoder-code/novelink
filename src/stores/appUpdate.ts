import { defineStore } from 'pinia'
import { ref } from 'vue'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { labelNow } from '@/i18n/label'
import { logError } from '@/log'
import { useDirtyStore } from '@/stores/dirty'
import { useFileUpdatesStore } from '@/stores/fileUpdates'
import { useToastStore } from '@/stores/toast'

export type UpdateState = 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'failed'

/** How long after start the automatic check waits, so it never slows the first screen. */
export const START_DELAY_MS = 8000

/** New versions of the app, from the GitHub releases. Nothing is downloaded until the user asks for it. */
export const useAppUpdateStore = defineStore('appUpdate', () => {
  const state = ref<UpdateState>('idle')
  /** The version found, while one is available or downloading. */
  const version = ref<string | null>(null)
  /** Downloaded share from 0 to 1, or null while the size is unknown. */
  const progress = ref<number | null>(null)
  let found: Update | null = null

  /** A quiet check only tells of a new version; a check the user asked for also tells of a failure. */
  async function lookFor(quiet: boolean) {
    // A version being downloaded or ready to install stays; a later check must not drop it.
    if (state.value === 'checking' || state.value === 'downloading' || state.value === 'ready') return
    state.value = 'checking'
    try {
      found = await check()
      version.value = found?.version ?? null
      state.value = found ? 'available' : 'latest'
      if (found && quiet) {
        useToastStore().push(
          labelNow(`有新版 ${found.version}，到「全域設定 → 一般 → 更新」安裝`, `Version ${found.version} is out: install it in Global settings → Updates`),
          'info',
        )
      }
    } catch (error) {
      state.value = 'failed'
      logError(`update check failed: ${String(error)}`)
      if (!quiet) useToastStore().pushError(error, labelNow('無法檢查更新，請稍後再試。', 'Could not check for updates. Try again later.'))
    }
  }

  /** Checks once after start when the setting allows it. */
  async function checkOnStart() {
    const prefs = useFileUpdatesStore()
    await prefs.load()
    if (!prefs.autoCheck) return
    await new Promise((resolve) => setTimeout(resolve, START_DELAY_MS))
    if (prefs.autoCheck) await lookFor(true)
  }

  /** Downloads in the background and checks the signature. Writing goes on meanwhile; nothing restarts. */
  async function download() {
    if (!found || state.value !== 'available') return
    state.value = 'downloading'
    progress.value = null
    let total = 0
    let got = 0
    try {
      await found.download((event) => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0
        else if (event.event === 'Progress') {
          got += event.data.chunkLength
          progress.value = total > 0 ? Math.min(1, got / total) : null
        }
      })
      state.value = 'ready'
      useToastStore().push(labelNow(`新版 ${found.version} 已下載，到「更新」重新啟動並安裝`, `Version ${found.version} is downloaded: restart to install it under Updates`), 'info')
    } catch (error) {
      state.value = 'available'
      logError(`update download failed: ${String(error)}`)
      useToastStore().pushError(error, labelNow('無法下載更新，請稍後再試。', 'Could not download the update. Try again later.'))
    }
  }

  /** Only when the user asks: saves or drops unsaved work first, as leaving a page does, then installs and restarts. */
  async function install() {
    if (!found || state.value !== 'ready') return
    if (!(await useDirtyStore().confirmDiscard())) return
    try {
      await found.install()
      // Windows closes the app to run the installer; elsewhere the new version starts here.
      await relaunch()
    } catch (error) {
      logError(`update install failed: ${String(error)}`)
      useToastStore().pushError(error, labelNow('無法安裝更新，請稍後再試。', 'Could not install the update. Try again later.'))
    }
  }

  return { state, version, progress, lookFor, checkOnStart, download, install }
})
