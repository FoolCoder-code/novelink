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

/** The status-bar message. The shell task adds timers and the display component. */
export const useToastStore = defineStore('toast', () => {
  const current = ref<ToastMessage | null>(null)
  let next = 1

  function push(text: string, kind: ToastKind = 'error') {
    current.value = { id: next++, text, kind }
  }

  function pushError(error: unknown, fallback = GENERIC_ERROR) {
    push(isIpcError(error) && error.message ? error.message : fallback, 'error')
  }

  function clear() {
    current.value = null
  }

  return { current, push, pushError, clear }
})
