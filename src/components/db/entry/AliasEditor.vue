<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { saveEntry, type AliasDraft } from '@/api/save'
import { listEntryAliases, type AliasOrigin, type EffectiveAlias } from '@/api/world'
import { validateKey } from '@/db/handle'
import { useToastStore } from '@/stores/toast'

/** Returns the full desired list, a toast message for a client-side problem, or null for no change. */
type Edit = (list: EffectiveAlias[]) => AliasDraft[] | string | null

const props = defineProps<{ entryId: string; aliases: EffectiveAlias[] }>()
const emit = defineEmits<{ changed: [aliases: EffectiveAlias[]] }>()

const GENERIC_ERROR = '操作失敗，請再試一次'
const ORIGIN_LABEL: Record<AliasOrigin, string> = { own: '', group: '↓ 群組', project: '本專案' }

const toast = useToastStore()
const uid = useId()
// Server state. Drafts are kept apart until an action commits them.
const rows = ref<EffectiveAlias[]>([...props.aliases])
const textDrafts = reactive<Record<string, string>>({})
const keyDrafts = reactive<Record<string, string>>({})
const newText = ref('')
const pending = ref(0)
const busy = computed(() => pending.value > 0)
let queue: Promise<void> = Promise.resolve()

function toDraft(a: EffectiveAlias): AliasDraft {
  return { id: a.id, text: a.text, key: a.key, isPrimary: a.isPrimary }
}

function textOf(row: EffectiveAlias): string {
  return textDrafts[row.id] ?? row.text
}

function keyOf(row: EffectiveAlias): string {
  return keyDrafts[row.id] ?? row.key ?? ''
}

async function reload() {
  try {
    rows.value = await listEntryAliases(props.entryId)
  } catch (e) {
    toast.pushError(e, GENERIC_ERROR)
  }
}

async function apply(rowId: string | null, edit: Edit, onDone?: () => void) {
  try {
    const result = edit(rows.value)
    if (typeof result === 'string') {
      toast.push(result, 'error')
      return
    }
    if (result === null) return
    const saved = await saveEntry(props.entryId, { values: [], aliases: result })
    rows.value = saved.aliases
    onDone?.()
    emit('changed', saved.aliases)
  } catch (e) {
    toast.pushError(e, GENERIC_ERROR)
    await reload()
  } finally {
    if (rowId) {
      delete textDrafts[rowId]
      delete keyDrafts[rowId]
    }
  }
}

// One action at a time. Each edit reads the server state when it runs.
function enqueue(rowId: string | null, edit: Edit, onDone?: () => void): Promise<void> {
  pending.value += 1
  queue = queue
    .then(() => apply(rowId, edit, onDone))
    .catch(() => undefined)
    .finally(() => {
      pending.value -= 1
    })
  return queue
}

function addAlias() {
  const text = newText.value.trim()
  if (!text) {
    toast.push('別名不可為空', 'error')
    return
  }
  enqueue(
    null,
    (list) => {
      if (list.some((a) => a.text === text)) return '別名重複'
      return [...list.map(toDraft), { id: null, text, key: null, isPrimary: list.length === 0 }]
    },
    () => {
      newText.value = ''
    },
  )
}

function commitText(row: EffectiveAlias) {
  const draft = textDrafts[row.id]
  if (draft === undefined) return
  const text = draft.trim()
  if (text === row.text) {
    delete textDrafts[row.id]
    return
  }
  enqueue(row.id, (list) => {
    const current = list.find((a) => a.id === row.id)
    if (!current || current.text === text) return null
    if (!text) return '別名不可為空'
    if (list.some((a) => a.id !== row.id && a.text === text)) return '別名重複'
    return list.map((a) => ({ ...toDraft(a), text: a.id === row.id ? text : a.text }))
  })
}

function commitKey(row: EffectiveAlias) {
  const draft = keyDrafts[row.id]
  if (draft === undefined) return
  const key = draft.trim() || null
  if (key === row.key) {
    delete keyDrafts[row.id]
    return
  }
  enqueue(row.id, (list) => {
    const current = list.find((a) => a.id === row.id)
    if (!current || current.key === key) return null
    if (key !== null) {
      const problem = validateKey(key)
      if (problem) return problem
      if (list.some((a) => a.id !== row.id && a.key === key)) return '鍵已被使用'
    }
    return list.map((a) => ({ ...toDraft(a), key: a.id === row.id ? key : a.key }))
  })
}

function restoreText(row: EffectiveAlias) {
  delete textDrafts[row.id]
}

function restoreKey(row: EffectiveAlias) {
  delete keyDrafts[row.id]
}

function onTextInput(row: EffectiveAlias, event: Event) {
  textDrafts[row.id] = (event.target as HTMLInputElement).value
}

function onKeyInput(row: EffectiveAlias, event: Event) {
  keyDrafts[row.id] = (event.target as HTMLInputElement).value
}

function setPrimary(row: EffectiveAlias) {
  enqueue(row.id, (list) => {
    const current = list.find((a) => a.id === row.id)
    if (!current || current.origin !== 'own' || current.isPrimary) return null
    return list.map((a) => ({ ...toDraft(a), isPrimary: a.id === row.id }))
  })
}

// Removing the primary promotes the first own alias. With none left, another primary must come first.
function remove(row: EffectiveAlias) {
  enqueue(row.id, (list) => {
    const removed = list.find((a) => a.id === row.id)
    if (!removed) return null
    const rest = list.filter((a) => a.id !== row.id)
    const promote = rest.find((a) => a.origin === 'own')
    if (removed.isPrimary && rest.length > 0 && !promote) return '請先指定另一個主要別名'
    return rest.map((a) => ({
      ...toDraft(a),
      isPrimary: removed.isPrimary ? a.id === promote?.id : a.isPrimary,
    }))
  })
}

watch(
  () => props.aliases,
  (list) => {
    rows.value = list
  },
)
</script>

<template>
  <section class="ae" aria-labelledby="ae-title">
    <div class="ae__head">
      <h2 id="ae-title" class="ae__title">條目別名 Aliases</h2>
    </div>

    <p v-if="rows.length === 0" class="nl-help">尚無別名</p>
    <ul v-else class="ae__list">
      <li v-for="row in rows" :key="row.id" class="ae__row">
        <input
          v-if="row.origin === 'own'"
          type="radio"
          class="ae__radio"
          :name="`${uid}-primary`"
          :checked="row.isPrimary"
          :disabled="busy"
          :aria-label="`設為主要別名 Set primary ${row.text}`"
          @change="setPrimary(row)"
        />
        <span v-else class="ae__radio-gap" aria-hidden="true" />

        <span v-if="row.origin === 'group'" class="ae__text">{{ row.text }}</span>
        <input
          v-else
          type="text"
          class="nl-input ae__input"
          aria-label="別名 Alias"
          :value="textOf(row)"
          :disabled="busy"
          @input="onTextInput(row, $event)"
          @blur="commitText(row)"
          @keydown.enter="commitText(row)"
          @keydown.esc="restoreText(row)"
        />

        <span v-if="row.isPrimary" class="nl-tag">主要 Primary</span>
        <span v-if="ORIGIN_LABEL[row.origin]" class="nl-help">{{ ORIGIN_LABEL[row.origin] }}</span>

        <template v-if="row.origin !== 'group'">
          <span class="nl-help">鍵 Key</span>
          <input
            type="text"
            class="nl-input ae__key"
            aria-label="別名鍵 Alias key"
            placeholder="—"
            :value="keyOf(row)"
            :disabled="busy"
            @input="onKeyInput(row, $event)"
            @blur="commitKey(row)"
            @keydown.enter="commitKey(row)"
            @keydown.esc="restoreKey(row)"
          />
          <button
            type="button"
            class="nl-pill__x"
            :aria-label="`移除別名 Remove ${row.text}`"
            :disabled="busy"
            @click="remove(row)"
          >
            <X :size="10" aria-hidden="true" />
          </button>
        </template>
      </li>
    </ul>

    <form class="ae__add" @submit.prevent="addAlias">
      <label class="nl-label" :for="`${uid}-new`">新增別名 Alias</label>
      <input
        :id="`${uid}-new`"
        v-model="newText"
        type="text"
        class="nl-input ae__input"
        placeholder="輸入新別名後按 Enter"
        :disabled="busy"
      />
      <button type="submit" class="nl-btn nl-btn--secondary nl-btn--sm" :disabled="busy">新增別名 Add</button>
    </form>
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
.ae__key {
  flex: 0 0 96px;
  min-width: 0;
  width: 96px;
}
.ae__text {
  flex: 1 1 160px;
  min-width: 0;
  color: var(--ink);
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
