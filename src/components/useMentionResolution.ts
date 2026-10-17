import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { resolveMentionIds } from '@/api/mention'
import { labelNow } from '@/i18n/label'
import { mentionRefs, refKey, type ResolvedMap } from '@/mention/anchors'
import { useToastStore } from '@/stores/toast'

/**
 * Resolutions keyed by token body, from one batch call per change.
 * A key missing from the map is not resolved yet.
 */
export function useMentionResolution(stored: Ref<string>, delayMs = 200) {
  const byKey = ref<ResolvedMap>({})
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0

  async function resolve(value: string) {
    const current = ++generation
    const refs = mentionRefs(value)
    if (refs.length === 0) {
      byKey.value = {}
      return
    }
    try {
      const results = await resolveMentionIds(refs)
      if (current !== generation) return
      byKey.value = Object.fromEntries(
        refs.map((ref, i) => {
          const r = results[i]
          return [
            refKey(ref),
            {
              status: r.status,
              displayText: r.displayText ?? '',
              handle: r.handle ?? '',
              name: r.name ?? '',
              typeId: r.typeId ?? '',
              entryId: r.entryId,
            },
          ]
        }),
      )
    } catch (e) {
      if (current !== generation) return
      byKey.value = {}
      useToastStore().pushError(e, labelNow('無法解析提及', 'Could not resolve mentions'))
    }
  }

  watch(
    stored,
    (value) => {
      clearTimeout(timer)
      timer = setTimeout(() => resolve(value), delayMs)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => clearTimeout(timer))

  return byKey
}
