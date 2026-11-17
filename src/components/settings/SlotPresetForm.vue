<script setup lang="ts">
import { computed, ref } from 'vue'
import UiChoice, { type ChoiceOption } from '@/ui/UiChoice.vue'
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
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiTextarea from '@/ui/UiTextarea.vue'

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

const kindItems = computed<ChoiceOption[]>(() =>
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
    <UiField :label="label('名稱', 'Name')" for="slot-preset-name" :invalid="invalid('name') === true">
      <UiInput id="slot-preset-name" v-model="name" type="text" :invalid="invalid('name') === true" />
    </UiField>

    <UiChoice :label="label('種類', 'Kind')" :options="kindItems" :model-value="kind" @update:model-value="setKind" />

    <div v-if="isSelect" class="spf__options">
      <span class="spf__label">{{ label('選項', 'Options') }}</span>
      <ChoicesEditor :choices="choices" :label="label('選項', 'Options')" @update:choices="setChoices" />
    </div>

    <template v-if="kind === 'TEXT'">
      <UiField :label="label('預設值（可留空）', 'Default (optional)')" for="slot-preset-default" :invalid="invalid('defaultValue') === true">
        <UiInput id="slot-preset-default" v-model="text" type="text" :invalid="invalid('defaultValue') === true" />
      </UiField>
    </template>
    <template v-else-if="kind === 'LONG_TEXT'">
      <UiField :label="label('預設值（可留空）', 'Default (optional)')" for="slot-preset-default" :invalid="invalid('defaultValue') === true">
        <UiTextarea id="slot-preset-default" v-model="text" :invalid="invalid('defaultValue') === true" />
      </UiField>
    </template>
    <template v-else-if="kind === 'NUMBER'">
      <UiField :label="label('預設值（可留空）', 'Default (optional)')" for="slot-preset-default" :invalid="invalid('defaultValue') === true">
        <UiInput id="slot-preset-default" v-model="text" type="text" inputmode="decimal" :invalid="invalid('defaultValue') === true" />
      </UiField>
    </template>
    <template v-else-if="kind === 'SELECT'">
      <UiField :label="label('預設選項（可留空）', 'Default option (optional)')" for="slot-preset-default" :invalid="invalid('defaultValue') === true">
        <UiSelect id="slot-preset-default" v-model="picked" :invalid="invalid('defaultValue') === true">
          <option value="">{{ label('無預設值', 'No default') }}</option>
          <option v-for="option in choiceTexts" :key="option" :value="option">{{ option }}</option>
        </UiSelect>
      </UiField>
    </template>
    <fieldset v-else class="spf__checks" :aria-invalid="invalid('defaultValue')">
      <legend class="spf__label">{{ label('預設選項（可留空）', 'Default options (optional)') }}</legend>
      <label v-for="option in choiceTexts" :key="option" class="spf__check">
        <input v-model="checked" type="checkbox" :value="option" />
        {{ option }}
      </label>
    </fieldset>

    <div class="spf__actions">
      <UiButton type="submit" variant="primary">{{ label('儲存', 'Save') }}</UiButton>
    </div>
  </form>
</template>

<style scoped>
.spf { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.spf__options, .spf__checks { display: grid; gap: var(--cat-space-2); margin: 0; padding: 0; border: 0; }
.spf__label { color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.spf__checks { display: flex; flex-wrap: wrap; gap: var(--cat-space-3); }
.spf__check { display: inline-flex; align-items: center; gap: var(--cat-space-1); }
.spf__check input { accent-color: var(--cat-ink); }
.spf__actions { display: flex; justify-content: flex-end; }
</style>
