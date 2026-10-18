import { onBeforeUnmount, ref } from 'vue'
import type { EntryRef } from '@/components/slots/types'

const DEBOUNCE_MS = 200

interface TargetSearchOptions {
  idPrefix: string
  search: (text: string) => Promise<EntryRef[]>
  excludeId: () => string
  onEdit: () => void
}

// Debounced entry picker behind the relation target combobox.
export function useTargetSearch({ idPrefix, search, excludeId, onEdit }: TargetSearchOptions) {
  const query = ref('')
  const picked = ref<EntryRef | null>(null)
  const results = ref<EntryRef[]>([])
  const open = ref(false)
  const activeIndex = ref(-1)
  let timer: ReturnType<typeof setTimeout> | undefined

  function onQuery() {
    onEdit()
    picked.value = null
    open.value = true
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const found = await search(query.value)
      results.value = found.filter((entry) => entry.id !== excludeId())
      activeIndex.value = results.value.length > 0 ? 0 : -1
    }, DEBOUNCE_MS)
  }

  function pick(entry: EntryRef) {
    picked.value = entry
    query.value = entry.name
    open.value = false
    activeIndex.value = -1
  }

  function clear() {
    query.value = ''
    picked.value = null
  }

  function optionId(i: number) {
    return `${idPrefix}-opt-${i}`
  }

  function onComboKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (open.value) event.preventDefault()
      open.value = false
      return
    }
    if (!open.value || results.value.length === 0) return
    const count = results.value.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      activeIndex.value = (activeIndex.value + step + count) % count
    } else if (event.key === 'Enter' && activeIndex.value >= 0) {
      event.preventDefault()
      pick(results.value[activeIndex.value])
    }
  }

  onBeforeUnmount(() => clearTimeout(timer))

  return { query, picked, results, open, activeIndex, onQuery, pick, clear, optionId, onComboKey }
}
