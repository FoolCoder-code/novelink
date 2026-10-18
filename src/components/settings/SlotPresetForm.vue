<script setup lang="ts">
import { computed, ref } from 'vue'
import SegControl, { type SegItem } from '@/components/db/slots-designer/SegControl.vue'
import ChoicesEditor from '@/components/db/slots-designer/ChoicesEditor.vue'
import { newChoiceId, SLOT_KIND_LABELS, type Choice } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import {
  presetProblem,
  SLOT_PRESET_KINDS,
  useSlotPresetsStore,
  type PresetInput,
  type SlotPreset,
  type SlotPresetKind,
  type SlotPresetValue,
} from '@/stores/slotPresets'

const props = defineProps<{ preset: SlotPreset | null }>()
const emit = defineEmits<{ saved: [preset: SlotPreset] }>()

const label = useLabel()
const store = useSlotPresetsStore()

const seed = props.preset
const id = ref(seed?.id)
const name = ref(seed?.name ?? '')
const kind = ref<SlotPresetKind>(seed?.kind ?? 'TEXT')
const choices = ref<Choice[]>((seed?.options ?? []).map((text) => ({ id: newChoiceId(), label: text })))
const text = ref(typeof seed?.defaultValue === 'string' || typeof seed?.defaultValue === 'number' ? String(seed.defaultValue) : '')
const picked = ref(typeof seed?.defaultValue === 'string' ? seed.defaultValue : '')
const checked = ref<string[]>(Array.isArray(seed?.defaultValue) ? [...seed.defaultValue] : [])
const attempted = ref(false)

const isSelect = computed(() => kind.value === 'SELECT' || kind.value === 'MULTI_SELECT')
const choiceTexts = computed(() => choices.value.map((choice) => choice.label.trim()))

const kindItems = computed<SegItem[]>(() =>
  SLOT_PRESET_KINDS.map((value) => ({ value, label: SLOT_KIND_LABELS[value] })),
)

function defaultValue(): SlotPresetValue | undefined {
  switch (kind.value) {
    case 'NUMBER':
      return text.value.trim() === '' ? undefined : Number(text.value)
    case 'TEXT':
    case 'LONG_TEXT':
      return text.value
    case 'SELECT':
      return picked.value || undefined
    case 'MULTI_SELECT':
      return checked.value
  }
}

// Only the kind's own fields go in, so a value typed for another kind never reaches the store.
const candidate = computed<PresetInput>(() => ({
  id: id.value,
  name: name.value,
  kind: kind.value,
  options: isSelect.value ? choiceTexts.value : undefined,
  defaultValue: defaultValue(),
}))

const problem = computed(() => presetProblem(candidate.value, store.presets))

function invalid(field: 'name' | 'options' | 'defaultValue'): boolean | undefined {
  return attempted.value && problem.value?.field === field ? true : undefined
}

// A default that names a renamed or removed option stays as typed and is flagged on save.
function setChoices(next: Choice[]) {
  choices.value = next
}

function setKind(next: string) {
  kind.value = next as SlotPresetKind
  text.value = ''
  picked.value = ''
  checked.value = []
}

async function onSave() {
  attempted.value = true
  const saved = await store.save(candidate.value)
  if (!saved) return
  id.value = saved.id
  emit('saved', saved)
}
</script>

<template>
  <form class="spf" @submit.prevent="onSave">
    <div class="nl-field">
      <label class="nl-label" for="slot-preset-name">{{ label('名稱', 'Name') }}</label>
      <input
        id="slot-preset-name"
        v-model="name"
        class="nl-input"
        type="text"
        :aria-invalid="invalid('name')"
      />
    </div>

    <SegControl :label="label('種類', 'Kind')" :items="kindItems" :model-value="kind" @update:model-value="setKind" />

    <div v-if="isSelect" class="spf__options">
      <span class="nl-label">{{ label('選項', 'Options') }}</span>
      <ChoicesEditor :choices="choices" :label="label('選項', 'Options')" @update:choices="setChoices" />
    </div>

    <div class="nl-field">
      <template v-if="kind === 'TEXT'">
        <label class="nl-label" for="slot-preset-default">{{ label('預設值（可留空）', 'Default (optional)') }}</label>
        <input id="slot-preset-default" v-model="text" class="nl-input" type="text" :aria-invalid="invalid('defaultValue')" />
      </template>
      <template v-else-if="kind === 'LONG_TEXT'">
        <label class="nl-label" for="slot-preset-default">{{ label('預設值（可留空）', 'Default (optional)') }}</label>
        <textarea id="slot-preset-default" v-model="text" class="nl-input spf__long" :aria-invalid="invalid('defaultValue')" />
      </template>
      <template v-else-if="kind === 'NUMBER'">
        <label class="nl-label" for="slot-preset-default">{{ label('預設值（可留空）', 'Default (optional)') }}</label>
        <input
          id="slot-preset-default"
          v-model="text"
          class="nl-input"
          type="text"
          inputmode="decimal"
          :aria-invalid="invalid('defaultValue')"
        />
      </template>
      <template v-else-if="kind === 'SELECT'">
        <label class="nl-label" for="slot-preset-default">{{ label('預設選項（可留空）', 'Default option (optional)') }}</label>
        <select id="slot-preset-default" v-model="picked" class="nl-input" :aria-invalid="invalid('defaultValue')">
          <option value="">{{ label('無預設值', 'No default') }}</option>
          <option v-for="option in choiceTexts" :key="option" :value="option">{{ option }}</option>
        </select>
      </template>
      <fieldset v-else class="spf__checks" :aria-invalid="invalid('defaultValue')">
        <legend class="nl-label">{{ label('預設選項（可留空）', 'Default options (optional)') }}</legend>
        <label v-for="option in choiceTexts" :key="option" class="spf__check">
          <input v-model="checked" type="checkbox" :value="option" />
          {{ option }}
        </label>
      </fieldset>
    </div>

    <div class="spf__actions">
      <button type="submit" class="nl-btn nl-btn--primary">{{ label('儲存', 'Save') }}</button>
    </div>
  </form>
</template>

<style scoped>
.spf {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.spf__options,
.spf__checks {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  border: 0;
}

.spf__long {
  min-height: 72px;
  resize: vertical;
}

.spf__checks {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.spf__check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: var(--ink);
}

.spf__actions {
  display: flex;
  justify-content: flex-end;
}

.nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}
</style>
