<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  count: number
  first: number
  modelValue: number | null
  caption: string
  disabled?: boolean
  locked?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const KEY_STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }
const MAX_LABELS = 16
/** Room one number label needs, in px. Used once the track is measured. */
const LABEL_WIDTH = 24

const track = ref<HTMLElement | null>(null)
const width = ref(0)
let dragging = false
let observer: ResizeObserver | undefined

const last = computed(() => props.first + props.count - 1)
const shown = computed(() => props.modelValue ?? props.first)
const index = computed(() => Math.min(Math.max(shown.value - props.first, 0), props.count - 1))
const off = computed(() => Boolean(props.disabled || props.locked))
const capacity = computed(() => (width.value ? Math.floor(width.value / LABEL_WIDTH) : MAX_LABELS))
const labelStep = computed(() => [1, 2, 5, 10, 20, 50].find((step) => props.count / step <= capacity.value) ?? 100)
const ticks = computed(() => Array.from({ length: props.count }, (_, k) => k))
const numbers = computed(() => ticks.value.map((k) => (k % labelStep.value === 0 ? String(props.first + k) : '')))

function clamp(value: number): number {
  return Math.min(last.value, Math.max(props.first, value))
}

function select(value: number) {
  const next = clamp(value)
  if (!off.value && next !== props.modelValue) emit('update:modelValue', next)
}

onMounted(() => {
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => {
    width.value = entry.contentRect.width
  })
  observer.observe(track.value!)
})

onBeforeUnmount(() => observer?.disconnect())

/** A count that shrinks below the value pulls the value in at once. */
watch(last, (end) => {
  if (props.modelValue !== null && props.modelValue > end) emit('update:modelValue', end)
})

function pickAt(clientX: number) {
  const rect = track.value!.getBoundingClientRect()
  const ratio = rect.width ? (clientX - rect.left) / rect.width : 0
  select(props.first + Math.floor(ratio * props.count))
}

function onPointerDown(event: PointerEvent) {
  if (off.value) return
  dragging = true
  track.value?.setPointerCapture?.(event.pointerId)
  track.value?.focus()
  pickAt(event.clientX)
}

function onPointerMove(event: PointerEvent) {
  if (dragging) pickAt(event.clientX)
}

function onPointerUp() {
  dragging = false
}

function onKeydown(event: KeyboardEvent) {
  if (off.value) return
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    return select(event.key === 'Home' ? props.first : last.value)
  }
  const step = KEY_STEPS[event.key]
  if (!step) return
  event.preventDefault()
  select(shown.value + step)
}
</script>

<template>
  <div class="ruler" :class="{ 'is-off': off }">
    <div class="ruler__head">
      <span class="ruler__caption">{{ caption }}</span>
      <span class="ruler__read" :class="{ 'is-dim': modelValue === null }">{{ shown }} / {{ last }}</span>
    </div>
    <div
      ref="track"
      class="ruler__track"
      role="slider"
      aria-orientation="horizontal"
      :aria-label="caption"
      :aria-valuemin="first"
      :aria-valuemax="last"
      :aria-valuenow="shown"
      :aria-disabled="disabled ? 'true' : undefined"
      :tabindex="off ? -1 : 0"
      :inert="locked || undefined"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @keydown="onKeydown"
    >
      <span v-for="k in ticks" :key="k" class="ruler__tick" aria-hidden="true" />
      <span
        class="ruler__mark"
        :class="{ 'is-dim': modelValue === null }"
        aria-hidden="true"
        :style="{ left: `${((index + 0.5) / count) * 100}%` }"
      />
    </div>
    <div class="ruler__nums" aria-hidden="true">
      <span v-for="(text, k) in numbers" :key="k" class="ruler__num">{{ text }}</span>
    </div>
  </div>
</template>

<style scoped>
.ruler {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-1);
  width: 100%;
  min-width: 0;
  font-family: var(--font-sans);
  user-select: none;
}

.ruler__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}

.ruler__read {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ruler__read.is-dim {
  color: var(--ink-disabled);
}

.ruler__track {
  position: relative;
  display: flex;
  width: 100%;
  box-sizing: border-box;
  height: 28px;
  background: var(--surface-0);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  cursor: ew-resize;
  touch-action: none;
}

.ruler__track:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.ruler__tick {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
}

.ruler__tick::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 1px;
  height: 8px;
  margin: -4px 0 0 -1px;
  background: var(--border-strong);
}

.ruler__mark {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  background: var(--accent);
  border: 2px solid var(--surface-2);
  border-radius: var(--radius-full);
  box-shadow: var(--shadow-sm);
  transition: left var(--dur-snap) var(--ease-out);
}

.ruler__mark.is-dim {
  background: var(--ink-disabled);
}

.ruler__nums {
  display: flex;
  width: 100%;
}

.ruler__num {
  flex: 1 1 0;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
}

.ruler.is-off .ruler__track {
  border-style: dashed;
  background: var(--surface-1);
  cursor: default;
}

.ruler.is-off .ruler__caption,
.ruler.is-off .ruler__read,
.ruler.is-off .ruler__num {
  color: var(--ink-disabled);
}

.ruler.is-off .ruler__mark {
  background: var(--ink-disabled);
}
</style>
