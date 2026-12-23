import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { resolveMentions } from '@/api/mention'
import { findMentions } from '@/db/mention'
import { splitSegments } from '@/db/mentionToken'
import { labelNow } from '@/i18n/label'
import { mentionRefs, type ResolvedMap } from '@/mention/anchors'
import { resolveRefs } from '@/mention/convert'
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
      const resolved = await resolveRefs(refs)
      if (current === generation) byKey.value = resolved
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

/**
 * Literal texts (`{{…}}` or `@…`) in the plain runs of the stored text that do not resolve, from one batch call per
 * change. A literal that resolves stays plain.
 */
export function useBrokenLiterals(stored: Ref<string>, delayMs = 200) {
  const broken = ref<ReadonlySet<string>>(new Set())
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0

  async function resolve(value: string) {
    const current = ++generation
    const texts = [...new Set(plainLiterals(value))]
    if (texts.length === 0) {
      broken.value = new Set()
      return
    }
    try {
      const results = await resolveMentions(texts)
      if (current !== generation) return
      broken.value = new Set(texts.filter((_, i) => results[i]?.status === 'unresolved'))
    } catch (e) {
      if (current !== generation) return
      broken.value = new Set()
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

  return broken
}

function plainLiterals(stored: string): string[] {
  return splitSegments(stored).flatMap((seg) => ('text' in seg ? findMentions(seg.text).map((m) => m.raw) : []))
}
