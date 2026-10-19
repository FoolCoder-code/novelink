<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import EntityShape from '@/components/db/EntityShape.vue'
import { ENTITY_COLOR_TOKENS, isHexColor, normalizeHexColor, SHAPES, type EntityColorToken, type HexColor, type Shape } from '@/db/entityVisual'
import { useLabel } from '@/i18n/label'
import { NEUTRAL_LANE_COLOR } from '@/timeline/lane'

const props = defineProps<{ shape: Shape; color: string | null }>()

const emit = defineEmits<{
  'update:shape': [shape: Shape]
  'update:color': [color: string | null]
}>()

const SHAPE_LABEL_ID = 'lap-shape-label'
const COLOR_LABEL_ID = 'lap-color-label'
const DEFAULT = 'default'
const CUSTOM = 'custom'
const DEFAULT_CUSTOM: HexColor = '#808080'
type ColorChoice = typeof DEFAULT | typeof CUSTOM | EntityColorToken
const COLOR_CHOICES: ColorChoice[] = [DEFAULT, ...ENTITY_COLOR_TOKENS, CUSTOM]

const label = useLabel()

const shapeOptions = computed<{ value: Shape; label: string }[]>(() => [
  { value: 'circle', label: label('圓', 'Circle') },
  { value: 'diamond', label: label('菱形', 'Diamond') },
  { value: 'triangle', label: label('三角形', 'Triangle') },
  { value: 'hexagon', label: label('六邊形', 'Hexagon') },
  { value: 'rounded-square', label: label('圓角方形', 'Rounded square') },
])

const colorOptions = computed<{ value: EntityColorToken; label: string }[]>(() => [
  { value: 'entity-character', label: label('角色色', 'Character color') },
  { value: 'entity-location', label: label('地點色', 'Location color') },
  { value: 'entity-item', label: label('物品色', 'Item color') },
  { value: 'entity-faction', label: label('勢力色', 'Faction color') },
  { value: 'entity-event', label: label('事件色', 'Event color') },
])

const customValue = ref<HexColor>(DEFAULT_CUSTOM)
const choice = computed<ColorChoice>(() => {
  if (props.color === null) return DEFAULT
  return isHexColor(props.color) ? CUSTOM : (props.color as EntityColorToken)
})
const pickedCustom = computed<HexColor>(() => (isHexColor(props.color) ? normalizeHexColor(props.color) : customValue.value))
const shapeColor = computed<string>(() => props.color ?? NEUTRAL_LANE_COLOR)

function pickColor(next: ColorChoice) {
  if (next === DEFAULT) emit('update:color', null)
  else if (next === CUSTOM) emit('update:color', pickedCustom.value)
  else emit('update:color', next)
}

function onRadioKey(e: KeyboardEvent, values: readonly string[], current: string, pick: (v: string) => void) {
  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0
  if (!step) return
  e.preventDefault()
  const group = (e.currentTarget as HTMLElement).closest('[role="radiogroup"]')
  pick(values[(values.indexOf(current) + step + values.length) % values.length])
  nextTick(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}

function onShapeKey(e: KeyboardEvent) {
  onRadioKey(e, SHAPES, props.shape, (v) => emit('update:shape', v as Shape))
}

function onColorKey(e: KeyboardEvent) {
  onRadioKey(e, COLOR_CHOICES, choice.value, (v) => pickColor(v as ColorChoice))
}

// Space or Enter selects the custom radio only; the color input inside keeps its own keys.
function onCustomKey(e: KeyboardEvent) {
  if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault()
    pickColor(CUSTOM)
    return
  }
  onColorKey(e)
}

function onCustomInput(e: Event) {
  const value = (e.target as HTMLInputElement).value
  if (!isHexColor(value)) return
  customValue.value = normalizeHexColor(value)
  emit('update:color', customValue.value)
}

</script>

<template>
  <div class="lap">
    <div class="lap__field">
      <span :id="SHAPE_LABEL_ID" class="lap__label">{{ label('形狀', 'Shape') }}</span>
      <div role="radiogroup" :aria-labelledby="SHAPE_LABEL_ID" class="lap__options">
        <button
          v-for="s in shapeOptions"
          :key="s.value"
          type="button"
          role="radio"
          class="lap__option"
          :aria-checked="shape === s.value ? 'true' : 'false'"
          :tabindex="shape === s.value ? 0 : -1"
          @click="emit('update:shape', s.value)"
          @keydown="onShapeKey"
        >
          <EntityShape :shape="s.value" :color="shapeColor" />
          {{ s.label }}
        </button>
      </div>
    </div>

    <div class="lap__field">
      <span :id="COLOR_LABEL_ID" class="lap__label">{{ label('顏色', 'Color') }}</span>
      <div role="radiogroup" :aria-labelledby="COLOR_LABEL_ID" class="lap__options">
        <button
          type="button"
          role="radio"
          class="lap__option"
          :aria-checked="choice === DEFAULT ? 'true' : 'false'"
          :tabindex="choice === DEFAULT ? 0 : -1"
          @click="pickColor(DEFAULT)"
          @keydown="onColorKey"
        >
          <EntityShape :shape="shape" :color="NEUTRAL_LANE_COLOR" />
          {{ label('預設', 'Default') }}
        </button>
        <button
          v-for="c in colorOptions"
          :key="c.value"
          type="button"
          role="radio"
          class="lap__option"
          :aria-checked="choice === c.value ? 'true' : 'false'"
          :tabindex="choice === c.value ? 0 : -1"
          @click="pickColor(c.value)"
          @keydown="onColorKey"
        >
          <EntityShape :shape="shape" :color="c.value" />
          {{ c.label }}
        </button>
        <label
          role="radio"
          class="lap__option"
          :aria-checked="choice === CUSTOM ? 'true' : 'false'"
          :tabindex="choice === CUSTOM ? 0 : -1"
          @click="pickColor(CUSTOM)"
          @keydown="onCustomKey"
        >
          <EntityShape :shape="shape" :color="pickedCustom" />
          <span>{{ label('自訂', 'Custom') }}</span>
          <input
            class="lap__picker"
            type="color"
            :aria-label="label('自訂顏色', 'Custom color')"
            :value="pickedCustom"
            @input="onCustomInput"
          />
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lap { display: flex; flex-direction: column; gap: var(--space-2); }
.lap__field { display: flex; flex-direction: column; gap: var(--space-1); }
.lap__label { color: var(--ink-muted); font-size: 12px; }
.lap__options { display: flex; flex-wrap: wrap; gap: 6px; }
.lap__option { position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface-0); color: var(--ink-muted); font: inherit; font-size: 13px; cursor: pointer; }
.lap__option:hover { color: var(--ink); }
.lap__option[aria-checked='true'] { border-color: var(--accent); background: var(--surface-3); color: var(--ink); }
.lap__option:has(.lap__picker:focus-visible), .lap__option:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.lap__picker { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
