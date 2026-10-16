import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isIpcError } from '@/api/ipc'

export type ToastKind = 'error' | 'info' | 'success'

export interface ToastMessage {
  id: number
  text: string
  kind: ToastKind
}

const GENERIC_ERROR = '操作失敗，請再試一次。'
const DISMISS_MS: Record<ToastKind, number> = { error: 10_000, info: 6_000, success: 6_000 }

/** The status-bar message. A new message replaces the current one and auto-dismisses. */
export const useToastStore = defineStore('toast', () => {
  const current = ref<ToastMessage | null>(null)
  let next = 1
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancelTimer() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  function push(text: string, kind: ToastKind = 'error') {
    cancelTimer()
    current.value = { id: next++, text, kind }
    timer = setTimeout(clear, DISMISS_MS[kind])
  }

  function pushError(error: unknown, fallback = GENERIC_ERROR) {
    push(isIpcError(error) && error.message ? error.message : fallback, 'error')
  }

  function clear() {
    cancelTimer()
    current.value = null
  }

  return { current, push, pushError, clear }
})
