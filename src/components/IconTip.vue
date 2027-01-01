<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * One shared tip for every icon-only control. A button, link or radio with an `aria-label` and no visible text
 * shows that label after 350ms of hover or keyboard focus. An element with `data-tip-clipped` shows its text
 * (or the attribute's value) only while it is cut off. Anything inside a HoverTip or an InfoTip keeps its own tip.
 */
const DELAY_MS = 350
const GAP = 6
const EDGE = 8

const text = ref('')
const shown = ref(false)
const left = ref(0)
const top = ref(0)
const bubble = ref<HTMLElement | null>(null)
let timer = 0
let current: HTMLElement | null = null

function candidate(node: EventTarget | null): { el: HTMLElement; text: string } | null {
  const start = node instanceof Element ? node : null
  const el = start?.closest<HTMLElement>('[data-tip-clipped], button[aria-label], a[aria-label], [role="radio"][aria-label]')
  if (!el || el.closest('.nl-hovertip, .info-tip')) return null
  if (el.dataset.tipClipped !== undefined) {
    const own = el.dataset.tipClipped || el.textContent?.trim() || ''
    return own && el.scrollWidth > el.clientWidth ? { el, text: own } : null
  }
  // `innerText` leaves out a label that a narrow page hides. The test DOM does not have it.
  if ((el.innerText ?? el.textContent ?? '').trim() !== '') return null
  const label = el.getAttribute('aria-label')
  return label ? { el, text: label } : null
}

function hide() {
  window.clearTimeout(timer)
  shown.value = false
  current = null
}

function arm(node: EventTarget | null) {
  const found = candidate(node)
  if (!found) return hide()
  if (found.el === current) return
  hide()
  current = found.el
  timer = window.setTimeout(async () => {
    text.value = found.text
    shown.value = true
    await nextTick()
    place(found.el)
  }, DELAY_MS)
}

// Centered under the control, flipped above when the bottom has no room, kept inside the window.
function place(anchor: HTMLElement) {
  const a = anchor.getBoundingClientRect()
  const b = bubble.value?.getBoundingClientRect()
  if (!b) return
  left.value = Math.max(EDGE, Math.min(a.left + a.width / 2 - b.width / 2, window.innerWidth - b.width - EDGE))
  top.value = a.bottom + GAP + b.height > window.innerHeight ? a.top - GAP - b.height : a.bottom + GAP
}

const onOver = (e: MouseEvent) => arm(e.target)
const onFocus = (e: FocusEvent) => {
  if ((e.target as HTMLElement).matches?.(':focus-visible')) arm(e.target)
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && shown.value) {
    e.stopPropagation()
    hide()
  }
}

onMounted(() => {
  document.addEventListener('mouseover', onOver)
  document.addEventListener('mouseout', hide)
  document.addEventListener('focusin', onFocus)
  document.addEventListener('focusout', hide)
  document.addEventListener('pointerdown', hide, true)
  document.addEventListener('scroll', hide, true)
  document.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  document.removeEventListener('mouseover', onOver)
  document.removeEventListener('mouseout', hide)
  document.removeEventListener('focusin', onFocus)
  document.removeEventListener('focusout', hide)
  document.removeEventListener('pointerdown', hide, true)
  document.removeEventListener('scroll', hide, true)
  document.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <div v-if="shown" ref="bubble" role="tooltip" class="nl-icontip nl-glass nl-glass--tip" :style="{ left: `${left}px`, top: `${top}px` }">{{ text }}</div>
</template>

<style scoped>
.nl-icontip {
  position: fixed;
  z-index: var(--layer-tip);
  max-width: min(280px, calc(100vw - 16px));
  padding: 6px 10px;
  border-radius: var(--radius-lg);
  color: var(--ink);
  font-size: 13px;
  line-height: 20px;
  pointer-events: none;
}
</style>
