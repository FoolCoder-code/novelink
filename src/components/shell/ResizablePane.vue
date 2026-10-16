<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

const props = withDefaults(defineProps<{
  min: number
  max: number
  modelValue: number
  side?: 'left' | 'right'
  label: string
}>(), { side: 'right' })

const emit = defineEmits<{ 'update:modelValue': [width: number] }>()

const STEP = 8
const width = computed(() => clamp(props.modelValue))
const dragging = ref(false)
let startX = 0
let startWidth = 0

function clamp(value: number) {
  return Math.min(props.max, Math.max(props.min, value))
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  startX = e.clientX
  startWidth = width.value
  dragging.value = true
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDrag)
  window.addEventListener('pointercancel', stopDrag)
}

function onPointerMove(e: PointerEvent) {
  const dir = props.side === 'left' ? -1 : 1
  emit('update:modelValue', clamp(startWidth + dir * (e.clientX - startX)))
}

function stopDrag() {
  dragging.value = false
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopDrag)
  window.removeEventListener('pointercancel', stopDrag)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const dir = (e.key === 'ArrowRight' ? 1 : -1) * (props.side === 'left' ? -1 : 1)
    emit('update:modelValue', clamp(width.value + dir * STEP))
  } else if (e.key === 'Home') {
    e.preventDefault()
    emit('update:modelValue', props.min)
  } else if (e.key === 'End') {
    e.preventDefault()
    emit('update:modelValue', props.max)
  }
}

onBeforeUnmount(stopDrag)
</script>

<template>
  <div class="nl-pane" :style="{ width: `${width}px` }">
    <div class="nl-pane__content">
      <slot />
    </div>
    <div
      class="nl-pane__handle"
      :class="[`nl-pane__handle--${side}`, { 'nl-pane__handle--dragging': dragging }]"
      role="separator"
      aria-orientation="vertical"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="width"
      :aria-label="label"
      tabindex="0"
      @pointerdown="onPointerDown"
      @keydown="onKeydown"
      @dblclick="emit('update:modelValue', min)"
    />
  </div>
</template>

<style scoped>
.nl-pane {
  position: relative;
  flex: none;
  height: 100%;
  min-width: 0;
}

.nl-pane__content {
  height: 100%;
  overflow: auto;
}

.nl-pane__handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
  z-index: 1;
}

.nl-pane__handle--right {
  right: 0;
}

.nl-pane__handle--left {
  left: 0;
}

.nl-pane__handle:hover {
  background: var(--border-strong);
}

.nl-pane__handle.nl-pane__handle--dragging {
  background: var(--accent);
}

.nl-pane__handle:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 0;
}
</style>
