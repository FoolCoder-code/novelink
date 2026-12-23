<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { shouldAnimate } from '@/background/animate'
import { drawContour, drawGrain, drawMarble, FRAME_MS } from '@/background/renderers'
import { useAppearanceStore } from '@/stores/appearance'
import { useBackgroundImageStore } from '@/stores/backgroundImage'

const appearance = useAppearanceStore()
const image = useBackgroundImageStore()
const canvas = ref<HTMLCanvasElement | null>(null)

// Absent in some test environments (jsdom).
const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
let frame = 0
let lastDraw = 0
let seconds = 0

function draw() {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  const s = appearance.state
  if (s.mode === 'grain') drawGrain(el, ctx, s.grainPx, s.density.grain, seconds)
  else if (s.mode === 'contour') drawContour(el, ctx, seconds)
  else if (s.mode === 'marble') drawMarble(el, ctx, s.marbleContrast, seconds)
}

function tick(now: number) {
  frame = requestAnimationFrame(tick)
  const mode = appearance.state.mode
  if (mode === 'none' || mode === 'image' || now - lastDraw < FRAME_MS[mode]) return
  lastDraw = now
  seconds = now / 1000
  draw()
}

// One loop for every mode: any change stops it and restarts from the current time.
function syncLoop() {
  cancelAnimationFrame(frame)
  frame = 0
  const run = shouldAnimate({
    animate: appearance.state.animate,
    mode: appearance.state.mode,
    reducedMotion: motion?.matches ?? false,
    hidden: document.hidden,
  })
  if (run) frame = requestAnimationFrame(tick)
}

/** Set on the layer itself. On the root element, every move would restyle the whole page. */
function onPointer(event: PointerEvent) {
  canvas.value?.style.setProperty('--mx', `${event.clientX}px`)
  canvas.value?.style.setProperty('--my', `${event.clientY}px`)
}

async function refresh() {
  await nextTick()
  draw()
  syncLoop()
}

watch(() => [appearance.state.mode, appearance.state.grainPx, appearance.state.density.grain, appearance.state.marbleContrast], refresh)
watch(() => appearance.state.animate, syncLoop)
// Read once, when it is first wanted.
watch(() => appearance.state.mode, (mode) => mode === 'image' && image.url === null && image.load(), { immediate: true })
// A theme change redraws in the new ink colour, whichever way it came.
const themeObserver = new MutationObserver(draw)

onMounted(() => {
  void refresh()
  addEventListener('resize', draw)
  addEventListener('pointermove', onPointer)
  document.addEventListener('visibilitychange', syncLoop)
  motion?.addEventListener('change', syncLoop)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  removeEventListener('resize', draw)
  removeEventListener('pointermove', onPointer)
  document.removeEventListener('visibilitychange', syncLoop)
  motion?.removeEventListener('change', syncLoop)
  themeObserver.disconnect()
})
</script>

<template>
  <template v-if="appearance.state.mode === 'image'">
    <img v-if="image.url" :src="image.url" class="nl-backdrop nl-backdrop--image" alt="" />
  </template>
  <canvas
    v-else-if="appearance.state.mode !== 'none'"
    :key="appearance.state.mode"
    ref="canvas"
    class="nl-backdrop"
    :class="`nl-backdrop--${appearance.state.mode}`"
    aria-hidden="true"
  />
</template>
