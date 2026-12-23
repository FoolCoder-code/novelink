<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { EDITOR_WIDTH, useSettingsStore } from '@/stores/settings'

const STEP = 16

const label = useLabel()
const settings = useSettingsStore()
const handle = ref<HTMLElement | null>(null)
/** Where the drag began. */
let drag: { x: number; width: number } | null = null
const dragging = ref(false)

const page = () => handle.value!.parentElement!

/** The width the page around the box leaves it. Wider than that, the handle would run ahead of the edge. */
function room(): number {
  const around = page().closest('.nl-scene')?.parentElement
  if (!around) return EDITOR_WIDTH.max
  const style = getComputedStyle(around)
  return around.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
}

function clamp(value: number): number {
  const { min, max } = EDITOR_WIDTH
  return Math.round(Math.max(min, Math.min(max, room(), value)))
}

function start(event: PointerEvent) {
  if (event.button !== 0) return
  // The caret stays in the text.
  event.preventDefault()
  drag = { x: event.clientX, width: page().offsetWidth }
  dragging.value = true
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function move(event: PointerEvent) {
  // The box is centred, so each side takes half of a new width.
  if (drag) settings.editorWidth = clamp(drag.width + 2 * (event.clientX - drag.x))
}

function stop() {
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', stop)
  window.removeEventListener('pointercancel', stop)
  const was = drag
  drag = null
  dragging.value = false
  if (was) void settings.setEditorWidth(settings.editorWidth)
}

const KEYS: Record<string, number> = { ArrowRight: STEP, ArrowLeft: -STEP }
function onKeydown(event: KeyboardEvent) {
  const step = KEYS[event.key]
  if (step === undefined) return
  event.preventDefault()
  void settings.setEditorWidth(clamp(page().offsetWidth + step))
}

onBeforeUnmount(stop)
</script>

<template>
  <div
    ref="handle"
    class="nl-resize"
    :class="{ 'is-dragging': dragging }"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label('編輯框寬度', 'Editor width')"
    :aria-valuemin="EDITOR_WIDTH.min"
    :aria-valuemax="EDITOR_WIDTH.max"
    :aria-valuenow="settings.editorWidth"
    @pointerdown="start"
    @keydown="onKeydown"
    @dblclick="settings.setEditorWidth(EDITOR_WIDTH.initial)"
  />
</template>

<style scoped>
.nl-resize {
  position: absolute;
  top: 0;
  right: -5px;
  bottom: 0;
  z-index: 2;
  width: 8px;
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
}

/* A short grip on the edge tells that it can be dragged; the whole edge lights up under the pointer. */
.nl-resize::after {
  position: absolute;
  top: calc(50% - 12px);
  left: 3px;
  width: 2px;
  height: 24px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
  content: '';
}
.nl-resize:hover::after,
.nl-resize.is-dragging::after { top: 3px; height: calc(100% - 6px); background: var(--accent); }
.nl-resize:focus-visible { outline: 2px solid var(--focus-ring); }
</style>
