<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { X } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import type { EntryRef } from '@/components/slots/types'
import { isIpcError } from '@/api/ipc'
import { getEntryNames, type EntryName } from '@/api/summary'
import { useLabel } from '@/i18n/label'
import {
  addRelationAlias,
  createRelation,
  deleteRelation,
  deleteRelationAlias,
  listDerivedAliases,
  listRelationAliases,
  listRelationsForEntry,
  setRelationBidirectional,
  updateRelationKind,
  type DerivedAlias,
  type Relation,
  type RelationAlias,
} from '@/api/timeline'
import { formatMention } from '@/db/mention'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

type Direction = 'out' | 'in' | 'both'
type AliasSide = RelationAlias['side']

interface AliasGroup {
  side: AliasSide
  label: string
  items: RelationAlias[]
  editable: boolean
}

interface RelRow {
  relation: Relation
  aliases: RelationAlias[]
  direction: Direction
  otherId: string
}


const props = defineProps<{ entryId: string; handle: string }>()
const emit = defineEmits<{ changed: [] }>()

const DEBOUNCE_MS = 200

const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()
const label = useLabel()
const uid = useId()
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))

const rows = ref<RelRow[]>([])
const derived = ref<DerivedAlias[]>([])
const names = ref<Record<string, EntryName>>({})
const invalid = ref<string | null>(null)
const confirmingId = ref<string | null>(null)
const aliasDrafts = reactive<Record<string, string>>({})

const groupKey = ref('none')
const sortKey = ref('target')

const groupOptions = computed(() => [
  { value: 'none', label: label('無', 'None') },
  { value: 'kind', label: label('種類', 'Kind') },
])
const sortOptions = computed(() => [
  { value: 'target', label: label('對象', 'Target') },
  { value: 'kind', label: label('種類', 'Kind') },
  { value: 'created', label: label('建立順序', 'Created') },
])
const directions = computed<{ value: Direction; label: string }[]>(() => [
  { value: 'out', label: label('指向', 'Points to') },
  { value: 'in', label: label('被指向', 'Pointed at') },
  { value: 'both', label: label('雙向', 'Both') },
])

function directionText(d: Direction): string {
  if (d === 'in') return `← ${label('被指向', 'Pointed at')}`
  if (d === 'both') return `↔ ${label('雙向', 'Both')}`
  return `→ ${label('指向', 'Points to')}`
}

const newKind = ref('')
const direction = ref<Direction>('out')
const query = ref('')
const picked = ref<EntryRef | null>(null)
const results = ref<EntryRef[]>([])
const open = ref(false)
const activeIndex = ref(-1)
const listId = `${uid}-list`
const comboId = `${uid}-target`
const kindId = `${uid}-kind`
let timer: ReturnType<typeof setTimeout> | undefined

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

function compare(key: string): (a: RelRow, b: RelRow) => number {
  switch (key) {
    case 'kind':
      return (a, b) => a.relation.kind.localeCompare(b.relation.kind, 'zh-Hant')
    case 'created':
      return (a, b) => a.relation.createdAt - b.relation.createdAt
    default:
      return (a, b) => nameOf(a.otherId).localeCompare(nameOf(b.otherId), 'zh-Hant')
  }
}

const groups = computed(() => {
  const sorted = [...rows.value].sort(compare(sortKey.value))
  if (groupKey.value === 'none') return [{ key: 'all', label: '', items: sorted }]
  const byKind = new Map<string, RelRow[]>()
  for (const row of sorted) {
    const list = byKind.get(row.relation.kind) ?? []
    list.push(row)
    byKind.set(row.relation.kind, list)
  }
  return [...byKind].map(([kind, items]) => ({ key: kind, label: kind, items }))
})

async function load() {
  const id = props.entryId
  try {
    const [list, derivedList] = await Promise.all([listRelationsForEntry(id), listDerivedAliases(id)])
    const aliasLists = await Promise.all(list.map((r) => listRelationAliases(r.id)))
    const others = [
      ...new Set(list.map((r) => (r.sourceEntryId === id ? r.targetEntryId : r.sourceEntryId))),
    ]
    const found = others.length > 0 ? await getEntryNames(others) : []
    if (props.entryId !== id) return
    names.value = Object.fromEntries(found.map((n) => [n.id, n]))
    derived.value = derivedList
    rows.value = list.map((relation, i) => {
      const out = relation.sourceEntryId === id
      return {
        relation,
        aliases: aliasLists[i],
        direction: relation.bidirectional ? 'both' : out ? 'out' : 'in',
        otherId: out ? relation.targetEntryId : relation.sourceEntryId,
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

async function commitKind(row: RelRow, event: Event) {
  const input = event.target as HTMLInputElement
  const kind = input.value.trim()
  if (!kind) {
    invalid.value = kindField(row)
    toast.push(label('種類不可為空', 'Kind is required'))
    return
  }
  invalid.value = null
  if (kind === row.relation.kind) return
  const ok = await mutate(() => updateRelationKind(row.relation.id, kind))
  if (!ok) input.value = row.relation.kind
}

function revertKind(row: RelRow, event: Event) {
  const input = event.target as HTMLInputElement
  input.value = row.relation.kind
  invalid.value = null
}

async function removeRelation(row: RelRow) {
  confirmingId.value = null
  await mutate(() => deleteRelation(row.relation.id))
}

function mentionOf(alias: DerivedAlias, index: number): string {
  return formatMention({ handle: props.handle, head: alias.head, other: alias.otherHandle, idx: index + 1 })
}

async function copyMention(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch (e) {
    toast.pushError(e)
  }
}

function draftKey(relationId: string, side: AliasSide): string {
  return `${relationId}:${side}`
}

function kindField(row: RelRow): string {
  return `kind:${row.relation.id}`
}

function aliasField(row: RelRow, group: AliasGroup): string {
  return `alias:${draftKey(row.relation.id, group.side)}`
}

// One-way: only the source's aliases, editable at the source end. Two-way: both ends.
// Group relations are read-only here, so their aliases never become editable.
function aliasGroups(row: RelRow): AliasGroup[] {
  const own = !isGroup(row)
  const mine: AliasSide = row.relation.sourceEntryId === props.entryId ? 'source' : 'target'
  if (!row.relation.bidirectional) {
    return mine === 'source'
      ? [{ side: 'source', label: label('此條目的稱呼', 'Aliases here'), items: row.aliases, editable: own }]
      : [{ side: 'source', label: label('對方的稱呼', 'Aliases there'), items: row.aliases, editable: false }]
  }
  const theirs: AliasSide = mine === 'source' ? 'target' : 'source'
  return [
    { side: mine, label: label('此條目的稱呼', 'Aliases here'), items: row.aliases.filter((a) => a.side === mine), editable: own },
    { side: theirs, label: label('對方的稱呼', 'Aliases there'), items: row.aliases.filter((a) => a.side === theirs), editable: own },
  ]
}

async function setBidirectional(row: RelRow) {
  await mutate(() => setRelationBidirectional(row.relation.id, !row.relation.bidirectional))
}

async function addAlias(row: RelRow, group: AliasGroup) {
  const key = draftKey(row.relation.id, group.side)
  const text = (aliasDrafts[key] ?? '').trim()
  if (!text) {
    invalid.value = aliasField(row, group)
    toast.push(label('別名不可為空', 'Alias is required'))
    return
  }
  if (group.items.some((a) => a.text === text)) {
    invalid.value = aliasField(row, group)
    toast.push(label('別名重複', 'Duplicate alias'))
    return
  }
  invalid.value = null
  const ok = await mutate(() => addRelationAlias(row.relation.id, text, group.side))
  if (ok) aliasDrafts[key] = ''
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
    results.value = await db.lookup.search(query.value, null)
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

function onDirKey(event: KeyboardEvent, index: number) {
  const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[event.key]
  if (!step) return
  event.preventDefault()
  const next = (index + step + directions.value.length) % directions.value.length
  direction.value = directions.value[next].value
  const buttons = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')
  buttons?.[next]?.focus()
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
    direction.value === 'in' ? [target.id, props.entryId] : [props.entryId, target.id]
  const ok = await mutate(() => createRelation(source, dest, kind, direction.value === 'both'))
  if (!ok) return
  newKind.value = ''
  query.value = ''
  picked.value = null
}

watch(
  () => props.entryId,
  () => {
    rows.value = []
    derived.value = []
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
    </div>
    <ViewBar
      :group-options="groupOptions"
      :sort-options="sortOptions"
      :group="groupKey"
      :sort="sortKey"
      @update:group="groupKey = $event"
      @update:sort="sortKey = $event"
    />

    <table class="rt__table">
      <thead>
        <tr>
          <th scope="col">{{ label('方向', 'Direction') }}</th>
          <th scope="col">{{ label('種類', 'Kind') }}</th>
          <th scope="col">{{ label('對象', 'Target') }}</th>
          <th scope="col">{{ label('此關係下的別名', 'Aliases in context') }}</th>
          <th scope="col"><span class="rt__sr">{{ label('操作', 'Actions') }}</span></th>
        </tr>
      </thead>
      <tbody v-if="rows.length === 0">
        <tr>
          <td colspan="5" class="nl-help">{{ label('尚無關係', 'No relations yet') }}</td>
        </tr>
      </tbody>
      <template v-else>
      <tbody v-for="group in groups" :key="group.key">
        <tr v-if="group.label">
          <th scope="rowgroup" colspan="5" class="rt__group">{{ group.label }}</th>
        </tr>
        <tr v-for="row in group.items" :key="row.relation.id">
          <td>
            <span v-if="isGroup(row)">{{ directionText(row.direction) }}</span>
            <span v-else class="nl-switch">
              <span>{{ directionText(row.direction) }}</span>
              <button
                type="button"
                role="switch"
                class="nl-switch__track"
                :aria-label="label('雙向', 'Both')"
                :aria-checked="row.relation.bidirectional ? 'true' : 'false'"
                @click="setBidirectional(row)"
              />
            </span>
          </td>
          <td>
            <span v-if="isGroup(row)" class="rt__kind-group">
              <span>{{ row.relation.kind }}</span>
              <span class="rt__origin" :title="label('這是群組的關係，請在群組中修改', 'This relation belongs to the group')">↓ {{ label('群組', 'Group') }}</span>
            </span>
            <input
              v-else
              class="nl-input rt__kind"
              type="text"
              :aria-label="label('種類', 'Kind')"
              :value="row.relation.kind"
              :aria-invalid="invalid === kindField(row) ? 'true' : undefined"
              @input="invalid = null"
              @change="commitKind(row, $event)"
              @keydown.esc="revertKind(row, $event)"
            />
          </td>
          <td>
            <span class="rt__target">
              <EntityShape
                :shape="typeOf(row.otherId)?.entryType.shape ?? 'circle'"
                :color="typeOf(row.otherId)?.entryType.color ?? ''"
                :label="typeOf(row.otherId)?.entryType.name ?? label('未知類型', 'Unknown type')"
              />
              <RouterLink
                v-if="names[row.otherId]"
                :to="`${prefix}/${names[row.otherId].typeId}/${row.otherId}`"
              >{{ nameOf(row.otherId) }}</RouterLink>
              <span v-else>{{ nameOf(row.otherId) }}</span>
            </span>
          </td>
          <td>
            <div v-for="group in aliasGroups(row)" :key="group.side + group.label" class="rt__aliases">
              <span class="rt__alias-label">{{ group.label }}</span>
              <ul class="rt__pills" :aria-label="group.label">
                <li v-for="alias in group.items" :key="alias.id" class="nl-pill">
                  {{ alias.text }}
                  <button
                    v-if="group.editable"
                    type="button"
                    class="nl-pill__x"
                    :aria-label="`${label('移除關係別名', 'Remove')} ${alias.text}`"
                    @click="removeAlias(alias)"
                  >
                    <X :size="10" aria-hidden="true" />
                  </button>
                </li>
              </ul>
              <form
                v-if="group.editable"
                class="rt__alias-form"
                @submit.prevent="addAlias(row, group)"
              >
                <input
                  v-model="aliasDrafts[draftKey(row.relation.id, group.side)]"
                  type="text"
                  class="nl-input rt__alias-input"
                  :aria-label="`${group.label} ${label('新增關係別名', 'Add alias')}`"
                  :placeholder="label('新別名', 'New alias')"
                  :aria-invalid="invalid === aliasField(row, group) ? 'true' : undefined"
                  @input="invalid = null"
                />
                <button type="submit" class="nl-btn nl-btn--secondary nl-btn--xs">{{ label('新增', 'Add') }}</button>
              </form>
            </div>
          </td>
          <td>
            <button
              v-if="!isGroup(row) && confirmingId !== row.relation.id"
              type="button"
              class="nl-btn nl-btn--secondary nl-btn--xs"
              @click="confirmingId = row.relation.id"
            >
              {{ label('移除', 'Remove') }}
            </button>
            <span v-else-if="!isGroup(row)" class="rt__confirm">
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

    <div v-if="derived.length > 0" class="rt__derived">
      <h3 class="rt__sub">{{ label('派生別名', 'Derived aliases') }}</h3>
      <ul class="rt__derived-list">
        <li v-for="alias in derived" :key="alias.key" class="rt__derived-row">
          <span class="rt__mono">{{ alias.key }}</span>
          <ul class="rt__pills" :aria-label="`${alias.key} ${label('別名值', 'Values')}`">
            <li v-for="(value, i) in alias.values" :key="value.id" class="nl-pill">
              {{ value.text }}
              <span class="rt__mono">{{ mentionOf(alias, i) }}</span>
              <button
                type="button"
                class="nl-btn nl-btn--ghost nl-btn--xs"
                :aria-label="`${label('複製引用', 'Copy')} ${mentionOf(alias, i)}`"
                @click="copyMention(mentionOf(alias, i))"
              >
                {{ label('複製', 'Copy') }}
              </button>
            </li>
          </ul>
          <span v-if="alias.values.length === 0" class="nl-help">{{ label('尚無別名值', 'No alias values yet') }}</span>
        </li>
      </ul>
    </div>

    <form class="rt__form" :aria-label="label('新增關係', 'Add relation')" @submit.prevent="addRelation">
      <label class="nl-label" :for="kindId">{{ label('種類', 'Kind') }}</label>
      <input
        :id="kindId"
        v-model="newKind"
        type="text"
        class="nl-input rt__form-kind"
        :aria-invalid="invalid === 'newKind' ? 'true' : undefined"
        @input="invalid = null"
      />

      <div class="nl-seg" role="radiogroup" :aria-label="label('方向', 'Direction')">
        <button
          v-for="(opt, i) in directions"
          :key="opt.value"
          type="button"
          class="nl-seg__item"
          role="radio"
          :aria-checked="direction === opt.value ? 'true' : 'false'"
          :tabindex="direction === opt.value ? 0 : -1"
          @click="direction = opt.value"
          @keydown="onDirKey($event, i)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="rt__combo">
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

      <button type="submit" class="nl-btn nl-btn--secondary nl-btn--sm">＋ {{ label('新增關係', 'Add relation') }}</button>
    </form>
  </section>
</template>

<style scoped>
.rt {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
.rt :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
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
}
.rt__table td {
  padding: 8px;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
  color: var(--ink);
}
.rt__group {
  padding-top: 12px;
  color: var(--ink);
  font-weight: 600;
  text-align: left;
}
.rt__kind {
  width: 96px;
}
.rt__sub {
  margin: 0;
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
}
.rt__derived {
  display: grid;
  gap: var(--space-2);
}
.rt__derived-list {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.rt__derived-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.rt__mono {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}
.rt__kind-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.rt__origin {
  color: var(--ink-muted);
  font-size: 12px;
}
.rt__target {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.rt__target a {
  color: var(--accent-text);
}
.rt__aliases {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.rt__alias-label {
  color: var(--ink-muted);
  font-size: 12px;
}
.rt__pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.rt__alias-form {
  display: inline-flex;
  align-items: center;
  gap: 6px;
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
  align-items: flex-end;
  gap: var(--space-2);
}
.rt__form-kind {
  width: 120px;
}
.rt__combo {
  position: relative;
  display: grid;
  gap: 4px;
  min-width: 200px;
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
