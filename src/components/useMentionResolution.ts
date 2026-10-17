import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { resolveMentions, type Resolution } from '@/api/mention'
import { findMentions } from '@/db/mention'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

/**
 * Resolutions keyed by the mention's raw text, from one batch call per change.
 * A raw text missing from the map is not resolved yet.
 */
export function useMentionResolution(text: Ref<string>, delayMs = 200) {
  const byRaw = ref<Record<string, Resolution>>({})
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0

  async function resolve(value: string) {
    const current = ++generation
    const raws = [...new Set(findMentions(value).map((m) => m.raw))]
    if (raws.length === 0) {
      byRaw.value = {}
      return
    }
    try {
      const results = await resolveMentions(raws)
      if (current !== generation) return
      byRaw.value = Object.fromEntries(raws.map((raw, i) => [raw, results[i]]))
    } catch (e) {
      if (current !== generation) return
      byRaw.value = {}
      useToastStore().pushError(e, labelNow('無法解析提及', 'Could not resolve mentions'))
    }
  }

  watch(
    text,
    (value) => {
      clearTimeout(timer)
      timer = setTimeout(() => resolve(value), delayMs)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => clearTimeout(timer))

  return byRaw
}
