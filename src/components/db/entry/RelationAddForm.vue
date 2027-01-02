<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeftRight } from 'lucide-vue-next'
import { useDbStore } from '@/stores/db'
import { useToastStore } from '@/stores/toast'
import { useLabel } from '@/i18n/label'
import type { Direction } from './relationRows'
import { NEW_KIND, type KindSuggest } from './useKindSuggest'
import { useTargetSearch } from './useTargetSearch'
import KindCombobox from './KindCombobox.vue'
import { useFixedList } from './useFixedList'

const props = defineProps<{
  uid: string
  entryId: string
  selfName: string
  suggest: KindSuggest
  newKind: string
  invalid: string | null
  dimmed: boolean
  create: (source: string, dest: string, kind: string, bidirectional: boolean) => Promise<boolean>
}>()
const emit = defineEmits<{ 'update:invalid': [value: string | null] }>()

const db = useDbStore()
const toast = useToastStore()
const label = useLabel()

const selfIsSource = ref(true)
const bidirectional = ref(false)
const addDirection = computed<Direction>(() => (bidirectional.value ? 'both' : selfIsSource.value ? 'out' : 'in'))
// The chip on the left is always this entry, so an incoming relation points left.
const addArrows = computed(() => {
  const d = addDirection.value
  if (d === 'both') return { lead: '↔', tail: '↔' }
  return d === 'in' ? { lead: '←', tail: '—' } : { lead: '—', tail: '→' }
})
const preview = computed(() => {
  const target = picked.value?.name ?? label('對象', 'Target')
  const kind = props.newKind.trim() || label('種類', 'Kind')
  if (bidirectional.value) return `${props.selfName} ↔${kind}↔ ${target}`
  return selfIsSource.value ? `${props.selfName} —${kind}→ ${target}` : `${target} —${kind}→ ${props.selfName}`
})
const { query, picked, results, open, activeIndex, onQuery, pick, clear, optionId, onComboKey } = useTargetSearch({
  idPrefix: props.uid,
  search: (text) => db.lookup.search(text, null),
  excludeId: () => props.entryId,
  onEdit: () => emit('update:invalid', null),
})
const targetInput = ref<HTMLElement | null>(null)
const targetList = ref<HTMLElement | null>(null)
const { place: placeTarget } = useFixedList(targetInput, targetList, open)
watch(results, placeTarget, { flush: 'post' })
const listId = `${props.uid}-list`
const comboId = `${props.uid}-target`
const kindId = `${props.uid}-kind`
const formId = `${props.uid}-add`

function onKindInput(event: Event) {
  props.suggest.setKindText(NEW_KIND, (event.target as HTMLInputElement).value)
  emit('update:invalid', null)
  props.suggest.openKinds(NEW_KIND)
}

function pickKind(kind: string) {
  props.suggest.closeKinds()
  props.suggest.setKindText(NEW_KIND, kind)
}

function onKindKey(event: KeyboardEvent) {
  const options = props.suggest.kindOptions(NEW_KIND)
  if (event.key === 'Escape') {
    if (options.length > 0) {
      event.preventDefault()
      props.suggest.closeKinds()
    }
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (options.length === 0) return
    event.preventDefault()
    props.suggest.moveKindActive(NEW_KIND, event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Enter') {
    const choice = options[props.suggest.kindActive.value]
    if (choice !== undefined) {
      event.preventDefault()
      pickKind(choice)
    }
  }
}

async function addRelation() {
  const kind = props.newKind.trim()
  const target = picked.value
  if (!kind) {
    emit('update:invalid', 'newKind')
    toast.push(label('請輸入關係種類', 'Enter a relation kind'))
    return
  }
  if (!target) {
    emit('update:invalid', 'target')
    toast.push(label('請選擇對象', 'Choose a target'))
    return
  }
  if (target.id === props.entryId) {
    emit('update:invalid', 'target')
    toast.push(label('不能與自己建立關係', 'Cannot relate an entry to itself'))
    return
  }
  emit('update:invalid', null)
  const [source, dest] = addDirection.value === 'in' ? [target.id, props.entryId] : [props.entryId, target.id]
  const ok = await props.create(source, dest, kind, bidirectional.value)
  if (!ok) return
  props.suggest.setKindText(NEW_KIND, '')
  clear()
}
</script>

<template>
  <tfoot role="rowgroup" class="rt__add" :class="{ 'nl-locked': dimmed }" :aria-disabled="dimmed ? 'true' : undefined" :inert="dimmed || undefined">
    <tr role="row">
      <td role="cell">
        <form :id="formId" class="rt__form" :aria-label="label('新增關係', 'Add relation')" @submit.prevent="addRelation">
          <p class="rt__preview" aria-live="polite">{{ preview }}</p>
        </form>
        <div class="rt__sentence">
          <button
            type="button"
            class="nl-btn nl-btn--ghost nl-btn--xs rt__swap"
            :disabled="bidirectional"
            :aria-label="label('交換方向', 'Swap direction')"
            @click="selfIsSource = !selfIsSource"
          >
            <ArrowLeftRight :size="14" aria-hidden="true" />
          </button>
          <span class="rt__party">{{ selfName }}</span>
          <span class="rt__arrow" aria-hidden="true">{{ addArrows.lead }}</span>
          <span class="rt__kind-wrap">
            <label class="rt__sr" :for="kindId">{{ label('種類', 'Kind') }}</label>
            <KindCombobox
              :suggest="suggest"
              :suggest-key="NEW_KIND"
              :model-value="newKind"
              :invalid="invalid === 'newKind'"
              :input-id="kindId"
              :form="formId"
              :placeholder="label('種類', 'Kind')"
              input-class="nl-input rt__kind rt__form-kind"
              @input="onKindInput"
              @focus="suggest.openKinds(NEW_KIND)"
              @blur="suggest.closeKinds()"
              @keydown="onKindKey"
              @pick="pickKind"
            />
          </span>
          <span class="rt__arrow" aria-hidden="true">{{ addArrows.tail }}</span>
          <span class="rt__combo">
            <label class="rt__sr" :for="comboId">{{ label('對象', 'Target') }}</label>
            <input
              :id="comboId"
              ref="targetInput"
              v-model="query"
              type="text"
              class="nl-input"
              role="combobox"
              aria-autocomplete="list"
              :form="formId"
              :placeholder="label('對象', 'Target')"
              :aria-invalid="invalid === 'target' ? 'true' : undefined"
              :aria-expanded="open ? 'true' : 'false'"
              :aria-controls="listId"
              :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
              @input="onQuery"
              @focus="onQuery"
              @blur="open = false"
              @keydown="onComboKey"
            />
            <ul v-if="open" :id="listId" ref="targetList" role="listbox" :aria-label="label('對象', 'Target')" class="rt__list">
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
          </span>
        </div>
      </td>
      <td role="cell" class="rt__two-way">
        <span class="rt__cell-label" aria-hidden="true">{{ label('雙向', 'Two-way') }}</span>
        <span :id="`${uid}-new-bi`" class="rt__sr">{{ label('雙向', 'Two-way') }}</span>
        <button
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-labelledby="`${uid}-new-bi`"
          :aria-checked="bidirectional ? 'true' : 'false'"
          @click="bidirectional = !bidirectional"
        />
      </td>
      <td role="cell" class="rt__aliases-col" />
      <td role="cell" class="rt__names-col" />
      <td role="cell" class="rt__actions-cell">
        <button type="submit" :form="formId" class="nl-btn nl-btn--secondary nl-btn--xs">＋ {{ label('新增關係', 'Add relation') }}</button>
      </td>
    </tr>
  </tfoot>
</template>
