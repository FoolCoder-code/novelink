import { nameFinder } from '@/utils/names'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { getEntryNames, getTypeCounts, listEntrySummaries, type EntrySummary, type TypeCount } from '@/api/summary'
import { deleteEntry, listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import type { EntryRef, RelationLookup, TypeMark } from '@/components/slots/types'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { useTypeHealthStore } from '@/stores/typeHealth'

const genericError = () => labelNow('操作失敗，請再試一次。', 'Action failed. Try again.')
const EMPTY_QUERY_LIMIT = 20

export const useDbStore = defineStore('db', () => {
  const types = ref<EffectiveType[]>([])
  const counts = ref<Record<string, number>>({})
  const inheritedCounts = ref<Record<string, number>>({})
  const slots = ref<Record<string, Slot[]>>({})
  const summaries = ref<EntrySummary[]>([])
  const currentTypeId = ref<string | null>(null)
  const names = ref<Record<string, string>>({})
  // Type id of each name in `names`. A lost entry has none, so it cannot be opened.
  const typeIds = ref<Record<string, string>>({})
  const loading = ref(false)
  const error = ref<string | null>(null)
  const toast = useToastStore()
  const typeHealth = useTypeHealthStore()

  // Search results per type; dropped on refresh and reset.
  let searchCache = new Map<string, EntrySummary[]>()
  let busy = 0
  // Bumped by reset(). Work started in an older generation is dropped.
  let generation = 0
  // Set when a reloadScope finishes cleanly; the next DbLayout mount takes it instead of reloading.
  let scopeFresh = false

  const currentType = computed(() => types.value.find((t) => t.entryType.id === currentTypeId.value))
  const currentSlots = computed(() => (currentTypeId.value ? slots.value[currentTypeId.value] ?? [] : []))

  function typeById(id: string): EffectiveType | undefined {
    return types.value.find((t) => t.entryType.id === id)
  }

  function isGroupType(id: string): boolean {
    return typeById(id)?.source === 'group'
  }

  async function track(gen: number, task: () => Promise<void>) {
    busy += 1
    loading.value = true
    try {
      await task()
    } catch (e) {
      if (gen === generation) fail(e)
    } finally {
      if (gen === generation) {
        busy = Math.max(0, busy - 1)
        loading.value = busy > 0
      }
    }
  }

  function fail(e: unknown) {
    error.value = isIpcError(e) ? e.message : genericError()
    toast.pushError(e, genericError())
  }

  function applyCounts(rows: TypeCount[]) {
    counts.value = Object.fromEntries(rows.map((r) => [r.typeId, r.count]))
    inheritedCounts.value = Object.fromEntries(rows.map((r) => [r.typeId, r.inherited]))
  }

  function run(task: (gen: number) => Promise<void>): Promise<void> {
    const gen = generation
    error.value = null
    return track(gen, () => task(gen))
  }

  function cacheSummaryNames(list: EntrySummary[]) {
    for (const s of list) names.value[s.id] = s.name
  }

  // A type missing from the loaded list has no slots. Its entries open without an error.
  async function fetchSlots(typeId: string, gen: number) {
    const list = types.value.length > 0 && !typeById(typeId) ? [] : await listSlots(typeId)
    if (gen === generation) slots.value = { ...slots.value, [typeId]: list }
  }

  async function fetchSummaries(typeId: string, gen: number): Promise<EntrySummary[]> {
    const list = await listEntrySummaries(typeId)
    if (gen === generation) cacheSummaryNames(list)
    return list
  }

  // Skips the summaries if the user has already moved to another type.
  async function loadCurrent(typeId: string, gen: number) {
    await Promise.all([
      fetchSlots(typeId, gen),
      fetchSummaries(typeId, gen).then((list) => {
        if (gen === generation && currentTypeId.value === typeId) summaries.value = list
      }),
    ])
  }

  const loadTypes = () =>
    run(async (gen) => {
      const list = await listTypes()
      if (gen === generation) types.value = list
    })

  const loadCounts = () =>
    run(async (gen) => {
      const rows = await getTypeCounts()
      if (gen !== generation) return
      applyCounts(rows)
    })

  // Reloads the type list and counts for the open file after a switch.
  async function reloadScope() {
    const gen = generation
    await Promise.all([loadTypes(), loadCounts()])
    if (gen === generation && error.value === null) scopeFresh = true
  }

  function takeFreshScope(): boolean {
    const fresh = scopeFresh
    scopeFresh = false
    return fresh
  }

  const loadSlots = (typeId: string) => run((gen) => fetchSlots(typeId, gen))

  const loadSummaries = (typeId: string) =>
    run(async (gen) => {
      const list = await fetchSummaries(typeId, gen)
      if (gen === generation) summaries.value = list
    })

  const selectType = (typeId: string) =>
    run(async (gen) => {
      if (currentTypeId.value !== typeId) summaries.value = []
      currentTypeId.value = typeId
      await loadCurrent(typeId, gen)
    })

  const refresh = () =>
    run(async (gen) => {
      searchCache = new Map()
      const [list, rows] = await Promise.all([listTypes(), getTypeCounts()])
      if (gen !== generation) return
      types.value = list
      applyCounts(rows)
      if (currentTypeId.value) await loadCurrent(currentTypeId.value, gen)
    })

  const cacheNames = (ids: string[]) =>
    run(async (gen) => {
      const missing = [...new Set(ids)].filter((id) => !Object.hasOwn(names.value, id))
      if (missing.length === 0) return
      const found = await getEntryNames(missing)
      if (gen !== generation) return
      for (const e of found) {
        names.value[e.id] = e.name
        typeIds.value[e.id] = e.typeId
      }
    })

  async function searchEntries(query: string, typeId: string | null): Promise<EntryRef[]> {
    const gen = generation
    try {
      const key = typeId ?? ''
      let list = searchCache.get(key)
      if (!list) {
        list = await listEntrySummaries(typeId)
        if (gen !== generation) return []
        searchCache.set(key, list)
      }
      const found = nameFinder(query)
      const picked = query.trim()
        ? list.filter((s) => found(s.name, s.handle))
        : list.slice(0, EMPTY_QUERY_LIMIT)
      const refs = picked.map((s) => ({ id: s.id, name: s.name, typeId: s.typeId, handle: s.handle }))
      for (const r of refs) {
        names.value[r.id] = r.name
        typeIds.value[r.id] = r.typeId
      }
      return refs
    } catch (e) {
      if (gen === generation) fail(e)
      return []
    }
  }

  function typeMarkOf(id: string): TypeMark | undefined {
    const typeId = typeIds.value[id]
    const type = typeId ? typeById(typeId)?.entryType : undefined
    return type && { name: type.name, shape: type.shape, color: type.color }
  }

  function openEntry(id: string) {
    const typeId = typeIds.value[id]
    if (!typeId) return
    const { entryPath } = useEntryNavigation()
    // Dynamic: the router imports this store, so a static import would be circular.
    void import('@/router').then(({ router }) => router.push(entryPath(typeId, id)))
  }

  const lookup = computed<RelationLookup>(() => ({
    names: names.value,
    search: searchEntries,
    open: openEntry,
    typeOf: typeMarkOf,
  }))

  // Resolves false when the delete failed; the failure is already in the status bar.
  async function removeEntry(id: string): Promise<boolean> {
    try {
      await deleteEntry(id)
    } catch (e) {
      fail(e)
      return false
    }
    delete names.value[id]
    delete typeIds.value[id]
    searchCache = new Map()
    await Promise.all([refresh(), typeHealth.refresh()])
    return true
  }

  function reset() {
    generation += 1
    scopeFresh = false
    types.value = []
    counts.value = {}
    inheritedCounts.value = {}
    slots.value = {}
    summaries.value = []
    currentTypeId.value = null
    names.value = {}
    typeIds.value = {}
    loading.value = false
    error.value = null
    searchCache = new Map()
    busy = 0
  }

  return {
    types,
    counts,
    inheritedCounts,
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
    reloadScope,
    takeFreshScope,
    loadSlots,
    loadSummaries,
    selectType,
    refresh,
    cacheNames,
    removeEntry,
    reset,
  }
})
