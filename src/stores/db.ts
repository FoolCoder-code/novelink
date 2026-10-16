import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { getEntryNames, getTypeCounts, listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import type { EntryRef, RelationLookup } from '@/components/slots/types'

const GENERIC_ERROR = '操作失敗，請再試一次。'
const EMPTY_QUERY_LIMIT = 20

export const useDbStore = defineStore('db', () => {
  const types = ref<EffectiveType[]>([])
  const counts = ref<Record<string, number>>({})
  const slots = ref<Record<string, Slot[]>>({})
  const summaries = ref<EntrySummary[]>([])
  const currentTypeId = ref<string | null>(null)
  const names = ref<Record<string, string>>({})
  const loading = ref(false)
  const error = ref<string | null>(null)

  // Search results per type; dropped on refresh and reset.
  let searchCache = new Map<string, EntrySummary[]>()
  let busy = 0

  const currentType = computed(() => types.value.find((t) => t.entryType.id === currentTypeId.value))
  const currentSlots = computed(() => (currentTypeId.value ? slots.value[currentTypeId.value] ?? [] : []))

  function typeById(id: string): EffectiveType | undefined {
    return types.value.find((t) => t.entryType.id === id)
  }

  function isGroupType(id: string): boolean {
    return typeById(id)?.source === 'group'
  }

  async function track(task: () => Promise<void>) {
    busy += 1
    loading.value = true
    try {
      await task()
    } catch (e) {
      error.value = isIpcError(e) ? e.message : GENERIC_ERROR
    } finally {
      busy = Math.max(0, busy - 1)
      loading.value = busy > 0
    }
  }

  function run(task: () => Promise<void>): Promise<void> {
    error.value = null
    return track(task)
  }

  function cacheSummaryNames(list: EntrySummary[]) {
    for (const s of list) names.value[s.id] = s.name
  }

  async function fetchSlots(typeId: string) {
    slots.value = { ...slots.value, [typeId]: await listSlots(typeId) }
  }

  async function fetchSummaries(typeId: string): Promise<EntrySummary[]> {
    const list = await listEntrySummaries(typeId)
    cacheSummaryNames(list)
    return list
  }

  // Skips the summaries if the user has already moved to another type.
  async function loadCurrent(typeId: string) {
    await Promise.all([
      fetchSlots(typeId),
      fetchSummaries(typeId).then((list) => {
        if (currentTypeId.value === typeId) summaries.value = list
      }),
    ])
  }

  const loadTypes = () =>
    run(async () => {
      types.value = await listTypes()
    })

  const loadCounts = () =>
    run(async () => {
      const rows = await getTypeCounts()
      counts.value = Object.fromEntries(rows.map((r) => [r.typeId, r.count]))
    })

  const loadSlots = (typeId: string) => run(() => fetchSlots(typeId))

  const loadSummaries = (typeId: string) =>
    run(async () => {
      summaries.value = await fetchSummaries(typeId)
    })

  const selectType = (typeId: string) =>
    run(async () => {
      if (currentTypeId.value !== typeId) summaries.value = []
      currentTypeId.value = typeId
      await loadCurrent(typeId)
    })

  const refresh = () =>
    run(async () => {
      searchCache = new Map()
      const [list, rows] = await Promise.all([listTypes(), getTypeCounts()])
      types.value = list
      counts.value = Object.fromEntries(rows.map((r) => [r.typeId, r.count]))
      if (currentTypeId.value) await loadCurrent(currentTypeId.value)
    })

  const cacheNames = (ids: string[]) =>
    run(async () => {
      const missing = [...new Set(ids)].filter((id) => !Object.hasOwn(names.value, id))
      if (missing.length === 0) return
      const found = await getEntryNames(missing)
      for (const e of found) names.value[e.id] = e.name
    })

  async function searchEntries(query: string, typeId: string | null): Promise<EntryRef[]> {
    try {
      const key = typeId ?? ''
      let list = searchCache.get(key)
      if (!list) {
        list = await listEntrySummaries(typeId)
        searchCache.set(key, list)
      }
      const q = query.trim().toLowerCase()
      const picked = q
        ? list.filter((s) => s.name.toLowerCase().includes(q))
        : list.slice(0, EMPTY_QUERY_LIMIT)
      const refs = picked.map((s) => ({ id: s.id, name: s.name, typeId: s.typeId }))
      for (const r of refs) names.value[r.id] = r.name
      return refs
    } catch (e) {
      error.value = isIpcError(e) ? e.message : GENERIC_ERROR
      return []
    }
  }

  const lookup = computed<RelationLookup>(() => ({
    names: names.value,
    search: searchEntries,
  }))

  function reset() {
    types.value = []
    counts.value = {}
    slots.value = {}
    summaries.value = []
    currentTypeId.value = null
    names.value = {}
    loading.value = false
    error.value = null
    searchCache = new Map()
    busy = 0
  }

  return {
    types,
    counts,
    slots,
    summaries,
    currentTypeId,
    names,
    loading,
    error,
    currentType,
    currentSlots,
    typeById,
    isGroupType,
    lookup,
    loadTypes,
    loadCounts,
    loadSlots,
    loadSummaries,
    selectType,
    refresh,
    cacheNames,
    reset,
  }
})
