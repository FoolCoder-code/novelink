<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { isIpcError } from '@/api/ipc'
import { saveEntry, type AliasDraft, type EntrySaved } from '@/api/save'
import type { AliasOrigin, EffectiveAlias } from '@/api/world'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useDbStore } from '@/stores/db'

interface Row {
  key: number
  id: string | null
  text: string
  isPrimary: boolean
  origin: AliasOrigin
}

const props = defineProps<{ entryId: string; aliases: EffectiveAlias[] }>()
const emit = defineEmits<{
  state: [state: { dirty: boolean; valid: boolean; saving: boolean }]
  saved: [aliases: EffectiveAlias[]]
}>()

const GENERIC_ERROR = '操作失敗，請再試一次'
const ORIGIN_LABEL: Record<AliasOrigin, string> = { own: '', group: '↓ 群組', project: '本專案' }

const db = useDbStore()
const uid = useId()
let nextKey = 0
const rows = ref<Row[]>([])
const baseline = ref('')
const newText = ref('')
const addError = ref<string | null>(null)
const saveError = ref<string | null>(null)
const saving = ref(false)

function snapshot(list: Row[]): string {
  return JSON.stringify(list.map((r) => [r.id, r.text, r.isPrimary]))
}

function reset(list: EffectiveAlias[]) {
  rows.value = list.map((a) => ({
    key: nextKey++,
    id: a.id,
    text: a.text,
    isPrimary: a.isPrimary,
    origin: a.origin,
  }))
  baseline.value = snapshot(rows.value)
  addError.value = null
  saveError.value = null
}

reset(props.aliases)

function rowIssue(row: Row): string | null {
  const text = row.text.trim()
  if (!text) return '別名不可為空'
  if (rows.value.some((r) => r !== row && r.text.trim() === text)) return '別名重複'
  return null
}

const primaryIssue = computed(() =>
  rows.value.length > 0 && !rows.value.some((r) => r.isPrimary) ? '請選擇一個主要別名' : null,
)
const dirty = computed(() => snapshot(rows.value) !== baseline.value)
const valid = computed(() => !primaryIssue.value && rows.value.every((r) => !rowIssue(r)))

function addAlias() {
  const text = newText.value.trim()
  if (!text) {
    addError.value = '別名不可為空'
    return
  }
  if (rows.value.some((r) => r.text.trim() === text)) {
    addError.value = '別名重複'
    return
  }
  rows.value.push({ key: nextKey++, id: null, text, isPrimary: rows.value.length === 0, origin: 'own' })
  newText.value = ''
  addError.value = null
}

function setPrimary(row: Row) {
  for (const r of rows.value) r.isPrimary = r === row
}

// Removing the primary promotes the first own alias left, if any.
function remove(row: Row) {
  const index = rows.value.indexOf(row)
  if (index < 0) return
  rows.value.splice(index, 1)
  if (row.isPrimary) {
    const next = rows.value.find((r) => r.origin === 'own')
    if (next) next.isPrimary = true
  }
}

async function save() {
  saveError.value = null
  if (!valid.value) {
    saveError.value = '請先修正別名的錯誤'
    return
  }
  saving.value = true
  try {
    const drafts: AliasDraft[] = rows.value.map((r) => ({
      id: r.id,
      text: r.text.trim(),
      isPrimary: r.isPrimary,
    }))
    const saved: EntrySaved = await saveEntry(props.entryId, { values: [], aliases: drafts })
    reset(saved.aliases)
    emit('saved', saved.aliases)
    await db.refresh()
  } catch (e) {
    saveError.value = isIpcError(e) && e.code === 'invalid' ? e.message : GENERIC_ERROR
  } finally {
    saving.value = false
  }
}

// The dirty store treats a resolved save as success, so a failed save must throw.
async function saveForGuard() {
  await save()
  if (dirty.value) throw new Error(saveError.value ?? GENERIC_ERROR)
}

const guard = useUnsavedGuard(`aliases:${props.entryId}`, {
  save: saveForGuard,
  discard: () => reset(props.aliases),
})

watch(dirty, (d) => (d ? guard.markDirty() : guard.markClean()))

watch(() => props.aliases, (list) => reset(list))

watch(
  [dirty, valid, saving],
  ([d, v, s]) => emit('state', { dirty: d, valid: v, saving: s }),
  { immediate: true },
)

defineExpose({ save })
</script>

<template>
  <section class="ae" aria-labelledby="ae-title">
    <div class="ae__head">
      <h2 id="ae-title" class="ae__title">條目別名 Aliases</h2>
      <span v-if="dirty" class="nl-help">未儲存 Unsaved</span>
    </div>

    <p v-if="rows.length === 0" class="nl-help">尚無別名</p>
    <ul v-else class="ae__list">
      <li v-for="row in rows" :key="row.key" class="ae__row">
        <input
          v-if="row.origin === 'own'"
          type="radio"
          class="ae__radio"
          :name="`${uid}-primary`"
          :checked="row.isPrimary"
          :aria-label="`設為主要別名 Set primary ${row.text}`"
          @change="setPrimary(row)"
        />
        <span v-else class="ae__radio-gap" aria-hidden="true" />

        <span v-if="row.origin === 'group'" class="ae__text">{{ row.text }}</span>
        <input
          v-else
          v-model="row.text"
          type="text"
          class="nl-input ae__input"
          aria-label="別名 Alias"
          :aria-invalid="rowIssue(row) ? 'true' : undefined"
          :aria-describedby="rowIssue(row) ? `${uid}-err-${row.key}` : undefined"
        />

        <span v-if="row.isPrimary" class="nl-tag">主要 Primary</span>
        <span v-if="ORIGIN_LABEL[row.origin]" class="nl-help">{{ ORIGIN_LABEL[row.origin] }}</span>

        <button
          v-if="row.origin !== 'group'"
          type="button"
          class="nl-pill__x"
          :aria-label="`移除別名 Remove ${row.text}`"
          @click="remove(row)"
        >
          <X :size="10" aria-hidden="true" />
        </button>

        <p
          v-if="rowIssue(row)"
          :id="`${uid}-err-${row.key}`"
          class="nl-help nl-help--error ae__err"
        >
          {{ rowIssue(row) }}
        </p>
      </li>
    </ul>
    <p v-if="primaryIssue" class="nl-help nl-help--error">{{ primaryIssue }}</p>

    <form class="ae__add" @submit.prevent="addAlias">
      <label class="nl-label" :for="`${uid}-new`">新增別名 Alias</label>
      <input
        :id="`${uid}-new`"
        v-model="newText"
        type="text"
        class="nl-input ae__input"
        placeholder="輸入新別名後按 Enter"
      />
      <button type="submit" class="nl-btn nl-btn--secondary nl-btn--sm">新增別名 Add</button>
    </form>
    <p v-if="addError" class="nl-help nl-help--error">{{ addError }}</p>
    <p v-if="saveError" role="alert" class="nl-help nl-help--error">{{ saveError }}</p>
  </section>
</template>

<style scoped>
.ae {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
.ae :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.ae__head {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
}
.ae__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.ae__list {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.ae__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.ae__radio,
.ae__radio-gap {
  flex: none;
  width: 14px;
  height: 14px;
  margin: 0;
}
.ae__input {
  flex: 1 1 160px;
  min-width: 0;
  width: auto;
}
.ae__text {
  flex: 1 1 160px;
  min-width: 0;
  color: var(--ink);
}
.ae__err {
  flex-basis: 100%;
  margin: 0;
}
.ae__add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.ae__add .nl-input {
  flex: 1 1 200px;
  min-width: 0;
}
</style>
