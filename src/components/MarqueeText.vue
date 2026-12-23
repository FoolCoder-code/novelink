<script setup lang="ts">
import { ref, watch } from 'vue'
import { useMarquee } from '@/composables/useMarquee'

/** One clipped line of user text. While `run` is true, a line too long to fit slides to show its end. */
const props = defineProps<{ run?: boolean }>()

const box = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
const { running, sliding, shift, duration, start, stop } = useMarquee(box, inner)

watch(() => props.run, (on) => (on ? start() : stop()))
</script>

<template>
  <span ref="box" class="nl-mq" :class="{ 'nl-mq--run': running, 'nl-mq--slides': sliding }" :style="{ '--mq-shift': `${shift}px`, '--mq-dur': `${duration}s` }">
    <span ref="inner" class="nl-mq__in"><slot /></span>
  </span>
</template>

<style scoped>
.nl-mq {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nl-mq--slides .nl-mq__in {
  display: inline-block;
  transition: transform 180ms ease-out;
}

.nl-mq--run {
  text-overflow: clip;
}

.nl-mq--run .nl-mq__in {
  transform: translateX(var(--mq-shift));
  transition: transform var(--mq-dur) linear 350ms;
}

@media (prefers-reduced-motion: reduce) {
  .nl-mq--slides .nl-mq__in {
    transition: none;
  }
}
</style>
