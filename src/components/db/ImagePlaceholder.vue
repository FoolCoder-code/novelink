<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    label: string
    src?: string | null
    width?: number
    height?: number
    radius?: string
    disabled?: boolean
  }>(),
  { src: null, width: 200, height: 110, radius: 'var(--radius-md)', disabled: false },
)
const emit = defineEmits<{ select: [] }>()

const failed = ref(false)
const hasImage = computed(() => !!props.src && !failed.value)

// A mouse click leaves the button focused, so blur it to collapse the placeholder.
function activate(event?: MouseEvent | KeyboardEvent) {
  event?.preventDefault()
  if (event instanceof MouseEvent && event.detail > 0) (event.currentTarget as HTMLElement).blur()
  if (!props.disabled) emit('select')
}

watch(
  () => props.src,
  () => {
    failed.value = false
  },
)
</script>

<template>
  <span
    class="nl-img"
    :class="{ 'nl-img--set': hasImage }"
    :style="{ '--w': `${width}px`, '--h': `${height}px`, '--r': radius }"
  >
    <button
      type="button"
      class="nl-img-b"
      :aria-label="label"
      :aria-disabled="disabled ? 'true' : undefined"
      @click="activate"
      @keydown.enter="activate"
      @keydown.space="activate"
    >
      <img
        v-if="hasImage"
        class="nl-img__img"
        :src="src ?? undefined"
        :alt="label"
        loading="lazy"
        @error="failed = true"
      />
      <span v-else class="nl-img-in">{{ label }}</span>
    </button>
  </span>
</template>

<style scoped>
.nl-img--set {
  width: var(--w);
  height: var(--h);
}
.nl-img--set .nl-img-b {
  width: 100%;
  height: 100%;
  border-radius: var(--r);
}
.nl-img-b {
  cursor: pointer;
}
.nl-img-b[aria-disabled='true'] {
  cursor: default;
}
.nl-img-b:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .nl-img-b,
  .nl-img-in {
    transition: none;
  }
}
.nl-img__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
