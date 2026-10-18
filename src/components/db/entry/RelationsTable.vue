<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeftRight, X } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import type { EntryRef } from '@/components/slots/types'
import { isIpcError } from '@/api/ipc'
import { getEntryNames, type EntryName } from '@/api/summary'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useLabel } from '@/i18n/label'
import {
  addRelationAlias,
  createRelation,
  deleteRelation,
  deleteRelationAlias,
  inheritEntryRelations,
  isEntryRelationsInherited,
  listRelationAliases,
  listRelationEnds,
  listRelationKinds,
  renameRelationAlias,
  restoreEntryRelations,
  setRelationBidirectional,
  updateRelationKind,
  type Relation,
  type RelationAlias,
} from '@/api/timeline'
import { formatMention } from '@/db/mention'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { recordSaved } from '@/stores/saveStamp'
import { useToastStore } from '@/stores/toast'
import OriginBadge from '@/components/OriginBadge.vue'

type Direction = 'out' | 'in' | 'both'
type AliasSide = RelationAlias['side']

interface RelRow {
  relation: Relation
  ownSide: AliasSide | null
  ownValues: RelationAlias[]
  otherValues: RelationAlias[]
  direction: Direction
  otherId: string
  editable: boolean
}


const props = defineProps<{ entryId: string; handle: string; inheritable?: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const DEBOUNCE_MS = 200

const db = useDbStore()
const toast = useToastStore()
const confirm = useConfirmStore()
const label = useLabel()
const { entryPath } = useEntryNavigation()
const uid = useId()

const rows = ref<RelRow[]>([])
// Null until the first load; a group entry shows its relations once it inherits them.
const inherited = ref<boolean | null>(null)
const dimmed = computed(() => props.inheritable === true && inherited.value !== true)
const names = ref<Record<string, EntryName>>({})
const invalid = ref<string | null>(null)
const confirmingId = ref<string | null>(null)
const aliasDrafts = reactive<Record<string, string>>({})

const groupKey = ref('none')
const sortKey = ref('target')

const groupOptions = computed(() => [
  { value: 'none', label: label('無', 'None') },
  { value: 'kind', label: label('種類', 'Kind') },
  { value: 'target', label: label('對象', 'Target') },
])
const sortOptions = computed(() => [
  { value: 'target', label: label('對象', 'Target') },
  { value: 'kind', label: label('種類', 'Kind') },
  { value: 'created', label: label('建立順序', 'Created') },
])
type SentencePart = 'self' | 'other' | 'lead' | 'kind' | 'tail'

// Reads "此條目 —kind→ other" for outgoing and "other —kind→ 此條目" for incoming rows.
function sentenceOrder(row: RelRow): SentencePart[] {
  const first: SentencePart = row.direction === 'in' ? 'other' : 'self'
  return [first, 'lead', 'kind', 'tail', first === 'self' ? 'other' : 'self']
}

function arrowText(row: RelRow, part: 'lead' | 'tail'): string {
  if (row.direction === 'both') return '↔'
  return part === 'lead' ? '—' : '→'
}

// Screen readers get the direction the arrows show.
function directionWord(row: RelRow): string {
  if (row.direction === 'both') return label('雙向', 'Two-way')
  return row.direction === 'in' ? label('被指向', 'Pointed at') : label('指向', 'Points to')
}

// A value is edited on the other page only when that end holds a side here.
function editedOnOtherPage(row: RelRow): boolean {
  return !isGroup(row) && (row.relation.bidirectional || row.relation.sourceEntryId === props.entryId)
}

const PILL_PREVIEW = 1
const COLLAPSE_MIN = 2
type ListSide = 'own' | 'other'
const expandedLists = reactive<Record<string, boolean>>({})

function listKey(row: RelRow, side: ListSide): string {
  return `${row.relation.id}:${side}`
}

function listDomId(row: RelRow, side: ListSide): string {
  return `${uid}-${side}-${row.relation.id}`
}

function isListExpanded(row: RelRow, side: ListSide): boolean {
  return expandedLists[listKey(row, side)] === true
}

function isCollapsible(values: RelationAlias[]): boolean {
  return values.length >= COLLAPSE_MIN
}

function shownValues(row: RelRow, side: ListSide, values: RelationAlias[]): RelationAlias[] {
  return isCollapsible(values) && !isListExpanded(row, side) ? values.slice(0, PILL_PREVIEW) : values
}

function toggleList(row: RelRow, side: ListSide) {
  expandedLists[listKey(row, side)] = !isListExpanded(row, side)
}

function toggleText(row: RelRow, side: ListSide, total: number): string {
  return isListExpanded(row, side) ? label('收合', 'Collapse') : `${label('展開', 'Show all')} ${total}`
}

const NEW_KIND = 'new'
const kinds = ref<string[]>([])
const kindText = reactive<Record<string, string>>({})
const kindFocus = ref<string | null>(null)
const kindActive = ref(-1)

const newKind = ref('')
const selfIsSource = ref(true)
const bidirectional = ref(false)
const addDirection = computed<Direction>(() => (bidirectional.value ? 'both' : selfIsSource.value ? 'out' : 'in'))
const selfName = computed(() => names.value[props.entryId]?.name ?? label('此條目', 'This entry'))
// The chip on the left is always this entry, so an incoming relation points left.
const addArrows = computed(() => {
  const d = addDirection.value
  if (d === 'both') return { lead: '↔', tail: '↔' }
  return d === 'in' ? { lead: '←', tail: '—' } : { lead: '—', tail: '→' }
})
const preview = computed(() => {
  const target = picked.value?.name ?? label('對象', 'Target')
  const kind = newKind.value.trim() || label('種類', 'Kind')
  if (bidirectional.value) return `${selfName.value} ↔${kind}↔ ${target}`
  return selfIsSource.value ? `${selfName.value} —${kind}→ ${target}` : `${target} —${kind}→ ${selfName.value}`
})
const query = ref('')
const picked = ref<EntryRef | null>(null)
const results = ref<EntryRef[]>([])
const open = ref(false)
const activeIndex = ref(-1)
const listId = `${uid}-list`
const comboId = `${uid}-target`
const kindId = `${uid}-kind`
let timer: ReturnType<typeof setTimeout> | undefined

function kindQuery(key: string): string {
  return key === NEW_KIND ? newKind.value : (kindText[key] ?? '')
}

// Suggestions come from the project and its group. The exact typed text is not repeated.
function kindOptions(key: string): string[] {
  if (kindFocus.value !== key) return []
  const q = kindQuery(key).trim()
  return kinds.value.filter((k) => k !== q && k.includes(q)).slice(0, 8)
}

function kindListId(key: string): string {
  return `${uid}-kinds-${key}`
}

function kindOptionId(key: string, i: number): string {
  return `${uid}-kind-${key}-${i}`
}

function kindActiveId(key: string): string | undefined {
  return kindActive.value >= 0 && kindOptions(key)[kindActive.value] ? kindOptionId(key, kindActive.value) : undefined
}

function openKinds(key: string) {
  kindFocus.value = key
  kindActive.value = -1
}

function closeKinds() {
  kindFocus.value = null
  kindActive.value = -1
}

function reportError(e: unknown) {
  if (isIpcError(e) && e.code === 'notFound') toast.push(label('這是群組的關係，請在群組中修改', 'This relation belongs to the group'))
  else toast.pushError(e)
}

function isGroup(row: RelRow): boolean {
  return row.relation.origin === 'group'
}

function nameOf(id: string): string {
  return names.value[id]?.name ?? label('未知條目', 'Unknown entry')
}

function typeOf(id: string) {
  const typeId = names.value[id]?.typeId
  return typeId ? db.typeById(typeId) : undefined
}

// Target order keeps rows with the same counterpart adjacent: name, then id, then kind.
function compare(key: string): (a: RelRow, b: RelRow) => number {
  const byKind = (a: RelRow, b: RelRow) => a.relation.kind.localeCompare(b.relation.kind, 'zh-Hant')
  const byTarget = (a: RelRow, b: RelRow) =>
    nameOf(a.otherId).localeCompare(nameOf(b.otherId), 'zh-Hant') || a.otherId.localeCompare(b.otherId) || byKind(a, b)
  switch (key) {
    case 'kind':
      return byKind
    case 'created':
      return (a, b) => a.relation.createdAt - b.relation.createdAt
    default:
      return byTarget
  }
}

interface RowGroup {
  key: string
  label: string
  counterpartId: string | null
  items: RelRow[]
}

const groups = computed<RowGroup[]>(() => {
  const sorted = [...rows.value].sort(compare(sortKey.value))
  if (groupKey.value === 'none') return [{ key: 'all', label: '', counterpartId: null, items: sorted }]
  const byKey = new Map<string, RelRow[]>()
  for (const row of sorted) {
    const key = groupKey.value === 'target' ? row.otherId : row.relation.kind
    byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return [...byKey].map(([key, items]) => {
    const counterpart = groupKey.value === 'target'
    return { key, label: counterpart ? '' : key, counterpartId: counterpart ? key : null, items }
  })
})

// Rows that share a counterpart show a count, so duplicates read as one pair.
const counterpartCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const row of rows.value) counts.set(row.otherId, (counts.get(row.otherId) ?? 0) + 1)
  return counts
})

function sameCounterpartCount(row: RelRow): number {
  return counterpartCounts.value.get(row.otherId) ?? 0
}

function otherOf(relation: Relation, id: string): string {
  return relation.sourceEntryId === id ? relation.targetEntryId : relation.sourceEntryId
}

// Legacy 'source' rows on one-way relations are hidden.
function valuesOn(relation: Relation, aliases: RelationAlias[], side: AliasSide | null): RelationAlias[] {
  if (side === null) return []
  return aliases.filter((a) => a.side === side && (relation.bidirectional || a.side !== 'source'))
}

async function load() {
  const id = props.entryId
  try {
    const [ends, kindList, isInherited] = await Promise.all([
      listRelationEnds(id),
      listRelationKinds(),
      props.inheritable ? isEntryRelationsInherited(id) : false,
    ])
    kinds.value = kindList
    const aliasLists = await Promise.all(ends.map((end) => listRelationAliases(end.relation.id)))
    const others = [...new Set(ends.map((end) => otherOf(end.relation, id)))]
    const found = await getEntryNames([...new Set([id, ...others])])
    if (props.entryId !== id) return
    names.value = Object.fromEntries(found.map((n) => [n.id, n]))
    inherited.value = isInherited === true
    rows.value = ends.map(({ relation, ownSide, otherSide, editable }, i) => {
      const out = relation.sourceEntryId === id
      const aliases = aliasLists[i]
      const mySide: AliasSide = out ? 'source' : 'target'
      return {
        relation,
        ownSide,
        ownValues: valuesOn(relation, aliases, ownSide ?? mySide),
        otherValues: valuesOn(relation, aliases, otherSide),
        direction: relation.bidirectional ? 'both' : out ? 'out' : 'in',
        otherId: otherOf(relation, id),
        editable: editable === true,
      }
    })
  } catch (e) {
    if (props.entryId === id) toast.pushError(e)
  }
}

async function mutate(task: () => Promise<unknown>): Promise<boolean> {
  try {
    await task()
  } catch (e) {
    reportError(e)
    return false
  }
  await load()
  emit('changed')
  return true
}

function valueOf(event: Event): string {
  return (event.target as HTMLInputElement).value
}

// Typed text lives in kindText until the commit settles; a failed commit shows the stored kind again.
async function commitKind(row: RelRow, text: string) {
  const id = row.relation.id
  const kind = text.trim()
  if (!kind) {
    invalid.value = kindField(row)
    toast.push(label('種類不可為空', 'Kind is required'))
    return
  }
  invalid.value = null
  closeKinds()
  kindText[id] = kind
  if (kind !== row.relation.kind) await mutate(() => updateRelationKind(id, kind))
  delete kindText[id]
}

function revertKind(row: RelRow, event: Event) {
  delete kindText[row.relation.id]
  closeKinds()
  invalid.value = null
  ;(event.target as HTMLInputElement).value = row.relation.kind
}

function typeKind(key: string, event: Event) {
  if (key === NEW_KIND) newKind.value = valueOf(event)
  else kindText[key] = valueOf(event)
  invalid.value = null
  openKinds(key)
}

function pickKind(key: string, kind: string, row: RelRow | null) {
  closeKinds()
  if (key === NEW_KIND) newKind.value = kind
  else if (row) void commitKind(row, kind)
}

function onKindKey(event: KeyboardEvent, key: string, row: RelRow | null) {
  const options = kindOptions(key)
  if (event.key === 'Escape') {
    if (options.length > 0) {
      event.preventDefault()
      closeKinds()
    } else if (row) {
      revertKind(row, event)
    }
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (options.length === 0) return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    kindActive.value = (kindActive.value + step + options.length) % options.length
  } else if (event.key === 'Enter') {
    const choice = options[kindActive.value]
    if (choice !== undefined) {
      event.preventDefault()
      pickKind(key, choice, row)
    } else if (row) {
      event.preventDefault()
      void commitKind(row, valueOf(event))
    }
  }
}

async function removeRelation(row: RelRow) {
  confirmingId.value = null
  await mutate(() => deleteRelation(row.relation.id))
}

// A group relation is editable only when the backend marks an end inherited.
function isLocked(row: RelRow): boolean {
  return isGroup(row) && !row.editable
}

function isEditable(row: RelRow): boolean {
  return row.ownSide !== null && !isLocked(row)
}

// Inherit and restore change which group relations the entry holds, so the table reloads.
async function changeInheritance(write: () => Promise<boolean>) {
  try {
    await write()
  } catch (e) {
    toast.pushError(e)
    return
  }
  await load()
  emit('changed')
}

function inheritRelations() {
  return changeInheritance(() => recordSaved(inheritEntryRelations(props.entryId)))
}

async function restoreRelations() {
  const ok = await confirm.ask({
    title: label('還原關係與稱呼', 'Restore relations and aliases'),
    text: label('還原會丟掉此條目在專案中對關係與稱呼的修改，回到群組的內容。', 'Restore drops the project changes to these relations and aliases.'),
    confirmLabel: label('還原', 'Restore'),
    danger: true,
  })
  if (ok) await changeInheritance(() => recordSaved(restoreEntryRelations(props.entryId)))
}

// Only a one-way relation from this entry has no own side to edit.
function isOneWaySource(row: RelRow): boolean {
  return !row.relation.bidirectional && row.relation.sourceEntryId === props.entryId && !isGroup(row)
}

// A side's values are held by the entry at that side. Index follows the side's sort order.
function mentionFor(row: RelRow, alias: RelationAlias, index: number): string | null {
  const otherHandle = names.value[row.otherId]?.handle
  if (!otherHandle) return null
  const iAmSource = row.relation.sourceEntryId === props.entryId
  const heldByMe = (alias.side === 'source') === iAmSource
  const [holder, other] = heldByMe ? [props.handle, otherHandle] : [otherHandle, props.handle]
  return formatMention({ handle: holder, head: row.relation.kind, other, idx: index + 1 })
}

async function copyMention(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch (e) {
    toast.pushError(e)
  }
}

function kindField(row: RelRow): string {
  return `kind:${row.relation.id}`
}

function aliasField(row: RelRow): string {
  return `alias:${row.relation.id}`
}

async function setBidirectional(row: RelRow) {
  await mutate(() => setRelationBidirectional(row.relation.id, !row.relation.bidirectional))
}

async function addAlias(row: RelRow) {
  const side = row.ownSide
  if (side === null) return
  const text = (aliasDrafts[row.relation.id] ?? '').trim()
  if (!text) {
    invalid.value = aliasField(row)
    toast.push(label('別名不可為空', 'Alias is required'))
    return
  }
  if (row.ownValues.some((a) => a.text === text)) {
    invalid.value = aliasField(row)
    toast.push(label('別名重複', 'Duplicate alias'))
    return
  }
  invalid.value = null
  const ok = await mutate(() => addRelationAlias(row.relation.id, text, side))
  if (ok) aliasDrafts[row.relation.id] = ''
}

async function renameAlias(alias: RelationAlias, event: Event) {
  const input = event.target as HTMLInputElement
  const text = input.value.trim()
  if (!text) {
    input.value = alias.text
    toast.push(label('別名不可為空', 'Alias is required'))
    return
  }
  if (text === alias.text) return
  const ok = await mutate(() => renameRelationAlias(alias.id, text))
  if (!ok) input.value = alias.text
}

async function removeAlias(alias: RelationAlias) {
  await mutate(() => deleteRelationAlias(alias.id))
}

function onQuery() {
  invalid.value = null
  picked.value = null
  open.value = true
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const found = await db.lookup.search(query.value, null)
    results.value = found.filter((entry) => entry.id !== props.entryId)
    activeIndex.value = results.value.length > 0 ? 0 : -1
  }, DEBOUNCE_MS)
}

function pick(entry: EntryRef) {
  picked.value = entry
  query.value = entry.name
  open.value = false
  activeIndex.value = -1
}

function optionId(i: number) {
  return `${uid}-opt-${i}`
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

async function addRelation() {
  const kind = newKind.value.trim()
  const target = picked.value
  if (!kind) {
    invalid.value = 'newKind'
    toast.push(label('請輸入關係種類', 'Enter a relation kind'))
    return
  }
  if (!target) {
    invalid.value = 'target'
    toast.push(label('請選擇對象', 'Choose a target'))
    return
  }
  if (target.id === props.entryId) {
    invalid.value = 'target'
    toast.push(label('不能與自己建立關係', 'Cannot relate an entry to itself'))
    return
  }
  invalid.value = null
  const [source, dest] =
    addDirection.value === 'in' ? [target.id, props.entryId] : [props.entryId, target.id]
  const ok = await mutate(() => createRelation(source, dest, kind, bidirectional.value))
  if (!ok) return
  newKind.value = ''
  query.value = ''
  picked.value = null
}

watch(
  () => props.entryId,
  () => {
    rows.value = []
    invalid.value = null
    confirmingId.value = null
    void load()
  },
  { immediate: true },
)

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <section class="rt" aria-labelledby="rt-title">
    <div class="rt__head">
      <h2 id="rt-title" class="rt__title">{{ label('關係', 'Relations') }}</h2>
      <template v-if="inheritable && inherited !== null">
        <span v-if="inherited" class="nl-tag rt__inherited">{{ label('已繼承', 'Inherited') }}</span>
        <button v-if="!inherited" type="button" class="nl-btn nl-btn--secondary nl-btn--sm rt__inherit" @click="inheritRelations">
          {{ label('繼承此條目的關係與稱呼', 'Inherit relations and aliases') }}
        </button>
        <button v-else type="button" class="nl-btn nl-btn--secondary nl-btn--sm rt__restore" @click="restoreRelations">
          {{ label('還原', 'Restore') }}
        </button>
        <span v-if="!inherited" class="nl-help">{{ label('稱呼請在群組頁面或繼承後設定', 'Set aliases in the group page or after inheriting') }}</span>
      </template>
    </div>
    <ViewBar
      :group-options="groupOptions"
      :sort-options="sortOptions"
      :group="groupKey"
      :sort="sortKey"
      @update:group="groupKey = $event"
      @update:sort="sortKey = $event"
    />

    <div
      class="rt__scroll"
      :class="{ 'nl-locked': dimmed }"
      :aria-disabled="dimmed ? 'true' : undefined"
      :inert="dimmed || undefined"
    >
    <table class="rt__table">
      <thead>
        <tr>
          <th scope="col">{{ label('關係', 'Relation') }}</th>
          <th scope="col" class="rt__two-way">{{ label('雙向', 'Two-way') }}</th>
          <th scope="col" class="rt__names-col">{{ label('對方對此條目的稱呼', 'Their names for this') }}</th>
          <th scope="col" class="rt__names-col">{{ label('此條目對對方的稱呼', 'Names here for them') }}</th>
          <th scope="col" class="rt__actions-col"><span class="rt__sr">{{ label('操作', 'Actions') }}</span></th>
        </tr>
      </thead>
      <tbody v-if="rows.length === 0">
        <tr>
          <td colspan="5" class="nl-help">{{ label('尚無關係', 'No relations yet') }}</td>
        </tr>
      </tbody>
      <template v-else>
      <tbody v-for="group in groups" :key="group.key">
        <tr v-if="group.counterpartId">
          <th scope="rowgroup" colspan="5" class="rt__group">
            <span class="rt__party">
              <EntityShape
                :shape="typeOf(group.counterpartId)?.entryType.shape ?? 'circle'"
                :color="typeOf(group.counterpartId)?.entryType.color ?? ''"
                :label="typeOf(group.counterpartId)?.entryType.name ?? label('未知類型', 'Unknown type')"
              />
              {{ nameOf(group.counterpartId) }}
            </span>
            <span class="rt__count"> · {{ group.items.length }}</span>
          </th>
        </tr>
        <tr v-else-if="group.label">
          <th scope="rowgroup" colspan="5" class="rt__group">{{ group.label }}</th>
        </tr>
        <tr v-for="row in group.items" :key="row.relation.id">
          <td>
            <div class="rt__sentence">
              <template v-for="part in sentenceOrder(row)" :key="part">
                <span v-if="part === 'self'" class="rt__party">{{ label('此條目', 'This entry') }}</span>
                <span v-else-if="part === 'other'" class="rt__party">
                  <EntityShape
                    :shape="typeOf(row.otherId)?.entryType.shape ?? 'circle'"
                    :color="typeOf(row.otherId)?.entryType.color ?? ''"
                    :label="typeOf(row.otherId)?.entryType.name ?? label('未知類型', 'Unknown type')"
                  />
                  <RouterLink
                    v-if="names[row.otherId]"
                    :to="entryPath(names[row.otherId].typeId, row.otherId)"
                  >{{ nameOf(row.otherId) }}</RouterLink>
                  <span v-else>{{ nameOf(row.otherId) }}</span>
                  <span v-if="sameCounterpartCount(row) > 1" class="rt__dup">×{{ sameCounterpartCount(row) }}</span>
                </span>
                <span v-else-if="part === 'kind' && isLocked(row)" class="rt__party">{{ row.relation.kind }}</span>
                <span v-else-if="part === 'kind'" class="rt__kind-wrap">
                  <input
                    class="nl-input rt__kind"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    :aria-label="label('種類', 'Kind')"
                    :value="kindText[row.relation.id] ?? row.relation.kind"
                    :aria-invalid="invalid === kindField(row) ? 'true' : undefined"
                    :aria-expanded="kindOptions(row.relation.id).length > 0 ? 'true' : 'false'"
                    :aria-controls="kindListId(row.relation.id)"
                    :aria-activedescendant="kindActiveId(row.relation.id)"
                    @input="typeKind(row.relation.id, $event)"
                    @focus="openKinds(row.relation.id)"
                    @blur="closeKinds"
                    @change="commitKind(row, valueOf($event))"
                    @keydown="onKindKey($event, row.relation.id, row)"
                  />
                  <ul
                    v-if="kindOptions(row.relation.id).length > 0"
                    :id="kindListId(row.relation.id)"
                    role="listbox"
                    :aria-label="label('種類', 'Kind')"
                    class="rt__list rt__list--kind"
                  >
                    <li
                      v-for="(kind, i) in kindOptions(row.relation.id)"
                      :id="kindOptionId(row.relation.id, i)"
                      :key="kind"
                      role="option"
                      :aria-selected="i === kindActive ? 'true' : 'false'"
                      class="rt__option"
                      @mousedown.prevent="pickKind(row.relation.id, kind, row)"
                    >
                      {{ kind }}
                    </li>
                  </ul>
                </span>
                <span v-else class="rt__arrow" aria-hidden="true">{{ arrowText(row, part) }}</span>
              </template>
              <span class="rt__sr">{{ directionWord(row) }}</span>
            </div>
            <OriginBadge v-if="isGroup(row)" origin="group" class="rt__origin" :title="label('這是群組的關係，請在群組中修改', 'This relation belongs to the group')" />
          </td>
          <td class="rt__two-way">
            <template v-if="!isLocked(row)">
              <span :id="`${uid}-bi-${row.relation.id}`" class="rt__sr">{{ label('雙向', 'Two-way') }}</span>
              <button
                type="button"
                role="switch"
                class="nl-switch__track"
                :aria-labelledby="`${uid}-bi-${row.relation.id}`"
                :aria-checked="row.relation.bidirectional ? 'true' : 'false'"
                @click="setBidirectional(row)"
              />
            </template>
            <span v-else-if="row.relation.bidirectional" class="rt__switch-label">{{ label('雙向', 'Two-way') }}</span>
          </td>
          <td class="rt__names-cell">
            <ul
              :id="listDomId(row, 'own')"
              class="rt__names"
              :aria-label="label('對方對此條目的稱呼', 'Their names for this')"
            >
              <li v-for="(alias, i) in shownValues(row, 'own', row.ownValues)" :key="alias.id" class="rt__name">
                <input
                  v-if="isEditable(row)"
                  type="text"
                  class="nl-input rt__name-input"
                  :value="alias.text"
                  :aria-label="`${label('重新命名', 'Rename')} ${alias.text}`"
                  @change="renameAlias(alias, $event)"
                />
                <span v-else class="rt__name-text" :title="alias.text">{{ alias.text }}</span>
                <button
                  v-if="mentionFor(row, alias, i)"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs"
                  :aria-label="`${label('複製引用', 'Copy')} ${mentionFor(row, alias, i)}`"
                  @click="copyMention(mentionFor(row, alias, i)!)"
                >
                  {{ label('複製', 'Copy') }}
                </button>
                <button
                  v-if="isEditable(row)"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs rt__name-remove"
                  :aria-label="`${label('移除關係別名', 'Remove')} ${alias.text}`"
                  @click="removeAlias(alias)"
                >
                  <X :size="12" aria-hidden="true" />
                </button>
              </li>
            </ul>
            <button
              v-if="isCollapsible(row.ownValues)"
              type="button"
              class="nl-btn nl-btn--ghost nl-btn--xs rt__more"
              :aria-expanded="isListExpanded(row, 'own') ? 'true' : 'false'"
              :aria-controls="listDomId(row, 'own')"
              @click="toggleList(row, 'own')"
            >
              {{ toggleText(row, 'own', row.ownValues.length) }}
            </button>
            <span v-if="isOneWaySource(row)" class="nl-help">
              {{ label('稱呼請在被指向的條目頁面設定', 'Set names on the pointed-at entry') }}
            </span>
            <form v-if="isEditable(row)" class="rt__alias-form" @submit.prevent="addAlias(row)">
              <input
                v-model="aliasDrafts[row.relation.id]"
                type="text"
                class="nl-input rt__alias-input"
                :aria-label="`${label('對方對此條目的稱呼', 'Their names for this')} ${label('新增關係別名', 'Add alias')}`"
                :placeholder="label('新別名', 'New alias')"
                :aria-invalid="invalid === aliasField(row) ? 'true' : undefined"
                @input="invalid = null"
              />
              <button type="submit" class="nl-btn nl-btn--secondary nl-btn--xs">{{ label('新增', 'Add') }}</button>
            </form>
          </td>
          <td class="rt__names-cell">
            <ul
              :id="listDomId(row, 'other')"
              class="rt__names"
              :aria-label="label('此條目對對方的稱呼', 'Names here for them')"
            >
              <li v-for="(alias, i) in shownValues(row, 'other', row.otherValues)" :key="alias.id" class="rt__name">
                <span class="rt__name-text" :title="alias.text">{{ alias.text }}</span>
                <button
                  v-if="mentionFor(row, alias, i)"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs"
                  :aria-label="`${label('複製引用', 'Copy')} ${mentionFor(row, alias, i)}`"
                  @click="copyMention(mentionFor(row, alias, i)!)"
                >
                  {{ label('複製', 'Copy') }}
                </button>
              </li>
            </ul>
            <button
              v-if="isCollapsible(row.otherValues)"
              type="button"
              class="nl-btn nl-btn--ghost nl-btn--xs rt__more"
              :aria-expanded="isListExpanded(row, 'other') ? 'true' : 'false'"
              :aria-controls="listDomId(row, 'other')"
              @click="toggleList(row, 'other')"
            >
              {{ toggleText(row, 'other', row.otherValues.length) }}
            </button>
            <RouterLink
              v-if="names[row.otherId] && editedOnOtherPage(row)"
              class="rt__hint"
              :to="entryPath(names[row.otherId].typeId, row.otherId)"
            >{{ label('到對方頁面設定', 'Set on their page') }}</RouterLink>
          </td>
          <td class="rt__actions-cell">
            <button
              v-if="!isLocked(row) && confirmingId !== row.relation.id"
              type="button"
              class="nl-btn nl-btn--secondary nl-btn--xs"
              @click="confirmingId = row.relation.id"
            >
              {{ label('移除', 'Remove') }}
            </button>
            <span v-else-if="!isLocked(row)" class="rt__confirm">
              <span>{{ label('確定移除？', 'Confirm removal?') }}</span>
              <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="removeRelation(row)">
                {{ label('確定', 'Confirm') }}
              </button>
              <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="confirmingId = null">
                {{ label('取消', 'Cancel') }}
              </button>
            </span>
          </td>
        </tr>
      </tbody>
      </template>
    </table>
    </div>

    <form class="rt__form" :aria-label="label('新增關係', 'Add relation')" @submit.prevent="addRelation">
      <button
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs rt__swap"
        :disabled="bidirectional"
        :aria-label="label('交換方向', 'Swap direction')"
        @click="selfIsSource = !selfIsSource"
      >
        <ArrowLeftRight :size="14" aria-hidden="true" />
      </button>
      <div class="rt__field">
        <span class="nl-label">{{ label('此條目', 'This entry') }}</span>
        <span class="rt__chip">{{ selfName }}</span>
      </div>
      <span class="rt__arrow" aria-hidden="true">{{ addArrows.lead }}</span>
      <div class="rt__field rt__kind-wrap">
        <label class="nl-label" :for="kindId">{{ label('種類', 'Kind') }}</label>
        <input
          :id="kindId"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          class="nl-input rt__form-kind"
          :value="newKind"
          :aria-invalid="invalid === 'newKind' ? 'true' : undefined"
          :aria-expanded="kindOptions(NEW_KIND).length > 0 ? 'true' : 'false'"
          :aria-controls="kindListId(NEW_KIND)"
          :aria-activedescendant="kindActiveId(NEW_KIND)"
          @input="typeKind(NEW_KIND, $event)"
          @focus="openKinds(NEW_KIND)"
          @blur="closeKinds"
          @keydown="onKindKey($event, NEW_KIND, null)"
        />
        <ul
          v-if="kindOptions(NEW_KIND).length > 0"
          :id="kindListId(NEW_KIND)"
          role="listbox"
          :aria-label="label('種類', 'Kind')"
          class="rt__list rt__list--kind"
        >
          <li
            v-for="(kind, i) in kindOptions(NEW_KIND)"
            :id="kindOptionId(NEW_KIND, i)"
            :key="kind"
            role="option"
            :aria-selected="i === kindActive ? 'true' : 'false'"
            class="rt__option"
            @mousedown.prevent="pickKind(NEW_KIND, kind, null)"
          >
            {{ kind }}
          </li>
        </ul>
      </div>
      <span class="rt__arrow" aria-hidden="true">{{ addArrows.tail }}</span>

      <div class="rt__combo rt__field">
        <label class="nl-label" :for="comboId">{{ label('對象', 'Target') }}</label>
        <input
          :id="comboId"
          v-model="query"
          type="text"
          class="nl-input"
          role="combobox"
          aria-autocomplete="list"
          :aria-invalid="invalid === 'target' ? 'true' : undefined"
          :aria-expanded="open ? 'true' : 'false'"
          :aria-controls="listId"
          :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
          @input="onQuery"
          @focus="onQuery"
          @blur="open = false"
          @keydown="onComboKey"
        />
        <ul v-if="open" :id="listId" role="listbox" :aria-label="label('對象', 'Target')" class="rt__list">
          <li
            v-for="(entry, i) in results"
            :id="optionId(i)"
            :key="entry.id"
            role="option"
            :aria-selected="i === activeIndex ? 'true' : 'false'"
            class="rt__option"
            @mousedown.prevent="pick(entry)"
          >
            {{ entry.name }}
          </li>
        </ul>
      </div>

      <div class="rt__field">
        <span :id="`${uid}-new-bi`" class="nl-label">{{ label('雙向', 'Two-way') }}</span>
        <div class="rt__switch-box">
          <button
            type="button"
            role="switch"
            class="nl-switch__track"
            :aria-labelledby="`${uid}-new-bi`"
            :aria-checked="bidirectional ? 'true' : 'false'"
            @click="bidirectional = !bidirectional"
          />
        </div>
      </div>

      <button type="submit" class="nl-btn nl-btn--secondary nl-btn--sm">＋ {{ label('新增關係', 'Add relation') }}</button>
      <p class="rt__preview" aria-live="polite">{{ preview }}</p>
      <p class="nl-help rt__note">{{ label('稱呼請在被指向的條目頁面設定', 'Names are set on the pointed-at entry page') }}</p>
    </form>
  </section>
</template>

<style scoped>
.rt {
  display: grid;
  gap: var(--space-3);
  width: 100%;
  min-width: 0;
}
.rt :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.rt__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.rt__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.rt__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.rt__scroll {
  max-width: 100%;
  overflow-x: auto;
}
.rt__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.rt__table th {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  vertical-align: bottom;
  white-space: nowrap;
}
.rt__table td {
  padding: 8px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
.rt__table th.rt__names-col {
  min-width: 12em;
  white-space: nowrap;
}
.rt__names-cell {
  min-width: 12em;
  vertical-align: top;
}
.rt__two-way {
  width: 1%;
  min-width: 4em;
  white-space: nowrap;
}
.rt__actions-col {
  width: 1%;
  white-space: nowrap;
}
.rt__actions-cell {
  width: 1%;
  white-space: nowrap;
}
.rt__group {
  padding-top: 12px;
  color: var(--ink);
  font-weight: 600;
  text-align: left;
}
.rt__count,
.rt__dup {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 400;
}
.rt__kind {
  width: 96px;
}
.rt__sentence {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.rt__party {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}
.rt__party a {
  color: var(--accent-text);
}
.rt__arrow {
  display: inline-flex;
  align-items: center;
  min-height: var(--control-md);
  color: var(--ink-muted);
  white-space: nowrap;
}
.rt__switch-box {
  display: flex;
  align-items: center;
  height: var(--control-md);
}
.rt__switch-label {
  color: var(--ink-muted);
  font-size: 12px;
}
.rt__origin {
  display: inline-flex;
  max-width: 12em;
  margin-top: 4px;
  color: var(--ink);
  font-size: 12px;
}
.rt__field {
  display: grid;
  gap: 4px;
  align-content: start;
}
.rt__chip {
  display: inline-flex;
  align-items: center;
  height: var(--control-md);
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 14px;
}
.rt__swap {
  align-self: end;
  height: var(--control-md);
}
.rt__preview {
  flex-basis: 100%;
  margin: 0;
  color: var(--ink);
  font-size: 13px;
}
.rt__note {
  flex-basis: 100%;
  margin: 0;
}
.rt__names {
  display: flex;
  flex-direction: column;
  max-width: 240px;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.rt__name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--control-xs);
  padding: 2px 6px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.rt__name:last-child {
  border-bottom: 0;
}
.rt__name-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rt__name-input {
  flex: 1;
  min-width: 0;
  height: var(--control-xs);
  font-size: 12px;
}
.rt__name-remove {
  flex: none;
}
.rt__more {
  margin-top: 4px;
}
.rt__hint {
  color: var(--accent-text);
  font-size: 12px;
}
.rt__alias-form {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.rt__alias-input {
  width: 120px;
  height: var(--control-xs);
  font-size: 12px;
}
.rt__confirm {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.rt__form {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  align-items: flex-end;
  gap: var(--space-2);
}
.rt__form > * {
  min-width: 0;
  max-width: 100%;
}
.rt__form-kind {
  width: 120px;
  max-width: 100%;
}
.rt__combo {
  position: relative;
  display: grid;
  gap: 4px;
  min-width: min(200px, 100%);
}
.rt__combo .nl-input {
  width: 100%;
}
.rt__list {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 20;
  margin: 4px 0 0;
  padding: 4px;
  list-style: none;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.rt__kind-wrap {
  position: relative;
  display: grid;
  gap: 4px;
  align-content: start;
}
.rt__list--kind {
  right: auto;
  min-width: 160px;
}
.rt__option {
  min-height: var(--control-sm);
  padding: 0 8px;
  display: flex;
  align-items: center;
  border-radius: var(--radius-sm);
  cursor: pointer;
}
.rt__option[aria-selected='true'] {
  background: var(--accent-tint);
}
.rt .nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}
</style>
