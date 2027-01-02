<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from 'vue'
import { RouterLink } from 'vue-router'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import { isIpcError } from '@/api/ipc'
import { getEntryNames, type EntryName } from '@/api/summary'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import {
  addRelationAlias,
  createRelation,
  deleteRelation,
  deleteRelationAlias,
  isEntryRelationsInherited,
  listRelationAliases,
  listRelationEnds,
  listRelationKinds,
  listSharedAliases,
  renameRelationAlias,
  setRelationAliasesEnabled,
  setRelationBidirectional,
  setSharedAlias,
  updateRelationKind,
  type RelationAlias,
} from '@/api/timeline'
import { useDbStore } from '@/stores/db'
import { useToastStore } from '@/stores/toast'
import InfoTip from '@/components/InfoTip.vue'
import OriginBadge from '@/components/OriginBadge.vue'
import { aliasMention, buildRelRows, otherOf, type RelRow } from './relationRows'
import { editedOnOtherPage, isEditable, isGroupRow, isLocked } from './relationRules'
import { countCounterparts, groupRows } from './relationGroups'
import { useKindSuggest } from './useKindSuggest'
import AliasList from './AliasList.vue'
import KindCombobox from './KindCombobox.vue'
import RelationAddForm from './RelationAddForm.vue'
import RelationAliasForm from './RelationAliasForm.vue'
import RelationAliasesCell from './RelationAliasesCell.vue'
import RelationInheritActions from './RelationInheritActions.vue'

const props = defineProps<{ entryId: string; handle: string; inheritable?: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const db = useDbStore()
const toast = useToastStore()
const label = useLabel()
const { simple, minimal } = useInterfaceLevel()
/** A relation works without them, so a reduced interface shows them only where there are some, or never. */
const showsNames = computed(() => !simple.value || (!minimal.value && rows.value.some((row) => row.ownValues.length + row.otherValues.length > 0)))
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

/** Relations with the same entry stay together first, so the shared alias for that entry sits over them. */
const groupKey = ref('target')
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

function toggleList(row: RelRow, side: ListSide) {
  expandedLists[listKey(row, side)] = !isListExpanded(row, side)
}

// A side with no names and nothing to do there takes no space.
function showsOwnNames(row: RelRow): boolean {
  return (!simple.value && isEditable(row)) || row.ownValues.length > 0
}

function showsOtherNames(row: RelRow): boolean {
  return (!simple.value && editedOnOtherPage(row, props.entryId)) || row.otherValues.length > 0
}

const kinds = ref<string[]>([])
const newKind = ref('')
const suggest = useKindSuggest(uid, kinds, newKind)
const { kindText, kindActive, kindOptions, openKinds, closeKinds, setKindText, moveKindActive } = suggest
const selfName = computed(() => names.value[props.entryId]?.name ?? label('此條目', 'This entry'))

function reportError(e: unknown) {
  if (isIpcError(e) && e.code === 'notFound') toast.push(label('這是群組的關係，請在群組中修改', 'This relation belongs to the group'))
  else toast.pushError(e)
}

function nameOf(id: string): string {
  return names.value[id]?.name ?? label('未知條目', 'Unknown entry')
}

function typeOf(id: string) {
  const typeId = names.value[id]?.typeId
  return typeId ? db.typeById(typeId) : undefined
}

const groups = computed(() => groupRows(rows.value, groupKey.value, sortKey.value, nameOf))

/** This entry's shared alias for each entry it calls, by that entry's id. */
const shared = ref<Record<string, string>>({})
const sharedInvalid = ref<string | null>(null)

/** Only an entry this one points to can be called anything: a one-way relation toward this entry gives no name. */
function callsCounterpart(items: RelRow[]): boolean {
  return items.some((row) => row.direction !== 'in')
}

async function commitShared(otherId: string, event: Event) {
  const input = event.target as HTMLInputElement
  const text = input.value.trim()
  if (text === (shared.value[otherId] ?? '')) return
  try {
    const now = await setSharedAlias(props.entryId, otherId, text)
    shared.value = { ...shared.value, [otherId]: now ?? '' }
    input.value = now ?? ''
    sharedInvalid.value = null
    emit('changed')
  } catch (e) {
    sharedInvalid.value = otherId
    reportError(e)
  }
}
const counterpartCounts = computed(() => countCounterparts(rows.value))

function sameCounterpartCount(row: RelRow): number {
  return counterpartCounts.value.get(row.otherId) ?? 0
}

async function load() {
  const id = props.entryId
  try {
    const [ends, kindList, isInherited, sharedList] = await Promise.all([
      listRelationEnds(id),
      listRelationKinds(),
      props.inheritable ? isEntryRelationsInherited(id) : false,
      listSharedAliases(id),
    ])
    kinds.value = kindList
    const aliasLists = await Promise.all(ends.map((end) => listRelationAliases(end.relation.id)))
    const others = [...new Set(ends.map((end) => otherOf(end.relation, id)))]
    const found = await getEntryNames([...new Set([id, ...others])])
    if (props.entryId !== id) return
    names.value = Object.fromEntries(found.map((n) => [n.id, n]))
    shared.value = Object.fromEntries(sharedList.map((a) => [a.otherEntryId, a.text]))
    inherited.value = isInherited === true
    rows.value = buildRelRows(id, ends, aliasLists)
  } catch (e) {
    if (props.entryId === id) toast.pushError(e)
  }
}

async function reloadAfterWrite() {
  await load()
  emit('changed')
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
  setKindText(key, valueOf(event))
  invalid.value = null
  openKinds(key)
}

function pickKind(row: RelRow, kind: string) {
  closeKinds()
  void commitKind(row, kind)
}

function onKindKey(event: KeyboardEvent, row: RelRow) {
  const key = row.relation.id
  const options = kindOptions(key)
  if (event.key === 'Escape') {
    if (options.length > 0) {
      event.preventDefault()
      closeKinds()
    } else {
      revertKind(row, event)
    }
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (options.length === 0) return
    event.preventDefault()
    moveKindActive(key, event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const choice = options[kindActive.value]
    if (choice !== undefined) pickKind(row, choice)
    else void commitKind(row, valueOf(event))
  }
}

async function removeRelation(row: RelRow) {
  confirmingId.value = null
  await mutate(() => deleteRelation(row.relation.id))
}

function mentionFor(row: RelRow, alias: RelationAlias, index: number): string | null {
  return aliasMention(row, alias, index, { entryId: props.entryId, handle: props.handle }, names.value)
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

async function setAliasesEnabled(row: RelRow) {
  await mutate(() => setRelationAliasesEnabled(props.entryId, row.relation.id, !row.relation.aliasesEnabled))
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

function createEntryRelation(source: string, dest: string, kind: string, bidirectional: boolean) {
  return mutate(() => createRelation(source, dest, kind, bidirectional))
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

</script>

<template>
  <section class="rt" :class="{ 'rt--plain': !showsNames, 'rt--no-switch': simple }" aria-labelledby="rt-title">
    <h2 id="rt-title" class="rt__sr">{{ label('關係', 'Relations') }}</h2>
    <div v-if="inheritable && inherited !== null" class="rt__head">
      <RelationInheritActions
        :entry-id="entryId"
        :inherited="inherited === true"
        @changed="reloadAfterWrite"
      />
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
    <table class="rt__table" role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">{{ label('關係', 'Relation') }}</th>
          <th scope="col" role="columnheader" class="rt__two-way">{{ label('雙向', 'Two-way') }}</th>
          <th scope="col" role="columnheader" class="rt__aliases-col">{{ label('別名', 'Aliases') }}</th>
          <th scope="col" role="columnheader" class="rt__names-col">{{ label('雙方的別名', 'Names for each other') }}</th>
          <th scope="col" role="columnheader" class="rt__actions-col"><span class="rt__sr">{{ label('操作', 'Actions') }}</span></th>
        </tr>
      </thead>
      <tbody v-if="rows.length === 0" role="rowgroup">
        <tr role="row">
          <td colspan="5" role="cell" class="nl-help">{{ label('尚無關係', 'No relations yet') }}</td>
        </tr>
      </tbody>
      <template v-else>
      <tbody v-for="group in groups" :key="group.key" role="rowgroup">
        <tr v-if="group.counterpartId" role="row">
          <th scope="rowgroup" colspan="5" role="rowheader" class="rt__group">
            <span class="rt__party">
              <EntityShape
                :shape="typeOf(group.counterpartId)?.entryType.shape ?? 'circle'"
                :color="typeOf(group.counterpartId)?.entryType.color ?? ''"
                :label="typeOf(group.counterpartId)?.entryType.name ?? label('未知類型', 'Unknown type')"
              />
              {{ nameOf(group.counterpartId) }}
            </span>
            <span class="rt__count">{{ group.items.length }}</span>
            <span v-if="!minimal && callsCounterpart(group.items)" class="rt__shared">
              <label class="rt__shared-label" :for="`${uid}-shared-${group.counterpartId}`">{{ label('共同別名', 'Shared alias') }}</label>
              <InfoTip :text="label(`此條目怎麼稱呼${nameOf(group.counterpartId)}，不分哪一條關係；空白時用對方名稱`, 'What this entry calls them, whatever the relation; blank uses their name')" />
              <input
                :id="`${uid}-shared-${group.counterpartId}`"
                class="nl-input rt__shared-input"
                :value="shared[group.counterpartId] ?? ''"
                :placeholder="nameOf(group.counterpartId)"
                :aria-invalid="sharedInvalid === group.counterpartId ? 'true' : undefined"
                @change="commitShared(group.counterpartId, $event)"
                @keydown.enter="($event.target as HTMLInputElement).blur()"
              />
            </span>
          </th>
        </tr>
        <tr v-else-if="group.label" role="row">
          <th scope="rowgroup" colspan="5" role="rowheader" class="rt__group">{{ group.label }}</th>
        </tr>
        <tr v-for="row in group.items" :key="row.relation.id" role="row">
          <td role="cell">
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
                    :title="nameOf(row.otherId)"
                  >{{ nameOf(row.otherId) }}</RouterLink>
                  <span v-else>{{ nameOf(row.otherId) }}</span>
                  <span v-if="sameCounterpartCount(row) > 1" class="rt__dup">×{{ sameCounterpartCount(row) }}</span>
                </span>
                <span v-else-if="part === 'kind' && isLocked(row)" class="rt__party">{{ row.relation.kind }}</span>
                <span v-else-if="part === 'kind'" class="rt__kind-wrap">
                  <KindCombobox
                    :suggest="suggest"
                    :suggest-key="row.relation.id"
                    :model-value="kindText[row.relation.id] ?? row.relation.kind"
                    :invalid="invalid === kindField(row)"
                    input-class="nl-input rt__kind"
                    :aria-label="label('種類', 'Kind')"
                    @input="typeKind(row.relation.id, $event)"
                    @focus="openKinds(row.relation.id)"
                    @blur="closeKinds"
                    @change="commitKind(row, valueOf($event))"
                    @keydown="onKindKey($event, row)"
                    @pick="pickKind(row, $event)"
                  />
                </span>
                <span v-else class="rt__arrow" aria-hidden="true">{{ arrowText(row, part) }}</span>
              </template>
              <span class="rt__sr">{{ directionWord(row) }}</span>
            </div>
            <OriginBadge v-if="isGroupRow(row)"origin="group" class="rt__origin" :title="label('這是群組的關係，請在群組中修改', 'This relation belongs to the group')" />
          </td>
          <td role="cell" class="rt__two-way">
            <template v-if="!isLocked(row)">
              <span class="rt__cell-label" aria-hidden="true">{{ label('雙向', 'Two-way') }}</span>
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
          <RelationAliasesCell
            :row="row"
            :entry-id="entryId"
            :other-name="nameOf(row.otherId)"
            @toggle="setAliasesEnabled(row)"
          />
          <td role="cell" class="rt__names-cell" :class="{ 'rt__names--off': !row.relation.aliasesEnabled }">
            <span v-if="!row.relation.aliasesEnabled" class="nl-help rt__aliases-off">
              {{ label('別名已停用', 'Aliases are off') }}
            </span>
            <div v-if="showsOwnNames(row)" class="rt__side rt__side--own">
              <span class="rt__side-label">{{ label('對方對此條目的別名', 'Their names for this') }}</span>
              <AliasList
                :values="row.ownValues"
                :expanded="isListExpanded(row, 'own')"
                :editable="isEditable(row)"
                :list-id="listDomId(row, 'own')"
                :list-label="label('對方對此條目的別名', 'Their names for this')"
                :mention-of="(alias, i) => mentionFor(row, alias, i)"
                @toggle="toggleList(row, 'own')"
                @rename="renameAlias"
                @remove="removeAlias"
                @copy="copyMention"
              >
                <template v-if="isEditable(row)" #add>
                  <RelationAliasForm
                    :model-value="aliasDrafts[row.relation.id]"
                    :invalid="invalid === aliasField(row)"
                    @update:model-value="aliasDrafts[row.relation.id] = $event"
                    @edit="invalid = null"
                    @submit="addAlias(row)"
                  />
                </template>
              </AliasList>
            </div>
            <div v-if="showsOtherNames(row)" class="rt__side rt__side--other">
              <span class="rt__side-label">{{ label('此條目對對方的別名', 'Names here for them') }}</span>
              <AliasList
                :values="row.otherValues"
                :expanded="isListExpanded(row, 'other')"
                :editable="false"
                :list-id="listDomId(row, 'other')"
                :list-label="label('此條目對對方的別名', 'Names here for them')"
                :mention-of="(alias, i) => mentionFor(row, alias, i)"
                @toggle="toggleList(row, 'other')"
                @copy="copyMention"
              />
              <RouterLink
                v-if="names[row.otherId] && editedOnOtherPage(row, entryId)"
                class="nl-btn nl-btn--secondary nl-btn--xs rt__hint"
                :to="`${entryPath(names[row.otherId].typeId, row.otherId)}/relations`"
              >{{ label('到對方頁面設定', 'Set on their page') }}</RouterLink>
            </div>
          </td>
          <td role="cell" class="rt__actions-cell">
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
      <RelationAddForm
        v-model:invalid="invalid"
        :uid="uid"
        :entry-id="entryId"
        :self-name="selfName"
        :suggest="suggest"
        :new-kind="newKind"
        :dimmed="dimmed"
        :create="createEntryRelation"
      />
    </table>
    </div>

  </section>
</template>

<style>
.rt {
  display: grid;
  container-type: inline-size;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-3);
  width: 100%;
  min-width: 0;
}
/* Shown only in stacked rows, where the column headers are hidden. */
.rt__cell-label {
  display: none;
  color: var(--ink-muted);
  font-size: 12px;
}
.rt :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.rt--no-switch :is(.rt__aliases-col, .rt__aliases-cell),
.rt--plain :is(.rt__names-col, .rt__names-cell) { display: none; }
.rt__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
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
  /* Anchors the hidden text in the rows, so it scrolls with the table. */
  position: relative;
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
  padding: var(--space-2);
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}
.rt__table th.rt__names-col {
  min-width: 12em;
  white-space: nowrap;
}
.rt__names-cell {
  min-width: 12em;
}
.rt__side + .rt__side {
  margin-top: 8px;
}
.rt__side-label {
  display: block;
  margin-bottom: 4px;
  color: var(--ink-muted);
  font-size: 12px;
}
.rt__names--off {
  color: var(--ink-muted);
  opacity: 0.6;
}
.rt__aliases-col,
.rt__aliases-cell {
  width: 7em;
  min-width: 7em;
}
.rt__aliases-col {
  white-space: nowrap;
}
.rt__aliases-cell {
  white-space: nowrap;
}
.rt__no-aliases {
  display: inline-flex;
  color: var(--ink-muted);
}
.rt__two-way {
  width: 1%;
  min-width: 4em;
  white-space: nowrap;
}
/* The two switch columns centre their header and cells, in the middle of the row's height. */
.rt__table th.rt__two-way,
.rt__table th.rt__aliases-col,
.rt__table td.rt__two-way,
.rt__table td.rt__aliases-cell {
  text-align: center;
  vertical-align: middle;
}
.rt__table th.rt__two-way,
.rt__table th.rt__aliases-col { vertical-align: bottom; }
.rt__actions-col {
  width: 1%;
  white-space: nowrap;
}
.rt__actions-cell {
  width: 1%;
  white-space: nowrap;
}
/* The row's buttons stay at the right edge while a wide table scrolls under them. */
.rt__table td.rt__actions-cell {
  position: sticky;
  right: 0;
  background: var(--surface-1);
  box-shadow: -1px 0 0 var(--border-strong);
}
/* The question sits above its buttons, so asking does not widen the table. */
.rt__confirm > span {
  display: block;
  margin-bottom: 4px;
}
.rt__group {
  padding-top: 12px;
  color: var(--ink);
  font-weight: 600;
  text-align: left;
}
.rt__group > * + * { margin-left: 8px; }
.rt__shared {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 16px;
  font-weight: 400;
}
.rt__shared-label { color: var(--ink-muted); }
.rt__shared-input { width: 12em; height: var(--control-sm); }
.rt__count,
.rt__dup {
  flex: none;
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
  max-width: 16em;
  white-space: nowrap;
}
/* A long name shortens. Its row keeps the buttons in view. */
.rt__party a,
.rt__party > span {
  overflow: hidden;
  text-overflow: ellipsis;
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
.rt__hint {
  margin-top: 6px;
  text-decoration: none;
}
/* A block button sits on the cell's centre line; an inline one rides the text baseline. */
.rt__table td.rt__two-way .nl-switch__track,
.rt__table td.rt__aliases-cell .nl-switch__track {
  display: block;
  margin: 0 auto;
}
.rt__swap {
  height: var(--control-md);
}
.rt__preview,
.rt__form {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.rt__combo {
  position: relative;
  display: inline-grid;
  width: 200px;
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
  max-height: 240px;
  overflow-y: auto;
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
/* Narrower than the table's least width, each relation stacks: sentence, then the switches and Remove, then the names. */
@container (max-width: 719px) {
  .rt__table,
  .rt__table tbody,
  .rt__table tfoot { display: block; }
  .rt__table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .rt__table tr {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
  }
  .rt__table th,
  .rt__table td {
    display: block;
    width: auto;
    min-width: 0;
    padding: 0;
    border-bottom: 0;
  }
  /* Outranks the flex rule for the switch cells below, so a locked row's empty one leaves no gap. */
  .rt__table tr > td:empty { display: none; }
  .rt__table tr > :first-child,
  .rt__table td.rt__names-cell { grid-column: 1 / -1; }
  .rt__table td.rt__two-way,
  .rt__table td.rt__aliases-cell {
    display: flex;
    grid-row: 2;
    align-items: center;
    gap: var(--space-2);
    white-space: nowrap;
  }
  .rt__table td.rt__aliases-cell { grid-column: 2; }
  .rt--no-switch .rt__table td.rt__aliases-cell { display: none; }
  .rt__cell-label { display: inline; }
  .rt__table td.rt__two-way .nl-switch__track,
  .rt__table td.rt__aliases-cell .nl-switch__track { margin: 0; }
  .rt__table td.rt__actions-cell {
    position: static;
    grid-row: 2;
    grid-column: 3;
    justify-self: end;
    background: none;
    box-shadow: none;
  }
  .rt__table td.rt__names-cell { grid-row: 3; }
  .rt__table th.rt__group { padding-top: var(--space-3); white-space: normal; }
  .rt__shared {
    display: flex;
    flex-wrap: wrap;
    margin: var(--space-2) 0 0;
  }
  .rt__group > .rt__shared { margin-left: 0; }
  .rt__shared-input { flex: 1 1 8em; width: auto; min-width: 0; }
  .rt__combo { width: 100%; }
}
</style>
