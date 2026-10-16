<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{ label: string; src?: string | null; width?: number; height?: number; radius?: string }>(),
  { src: null, width: 200, height: 110, radius: 'var(--radius-md)' },
)
defineEmits<{ select: [] }>()

const failed = ref(false)
const hasImage = computed(() => !!props.src && !failed.value)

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
    <button type="button" class="nl-img-b" :aria-label="label">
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
.nl-img__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
