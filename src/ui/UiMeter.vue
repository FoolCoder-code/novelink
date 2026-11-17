<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ ratio: number; color?: string }>()
const percent = computed(() => Math.min(1, Math.max(0, props.ratio)) * 100)
</script>

<template>
  <span class="ui-meter" aria-hidden="true" data-ui="meter">
    <span class="ui-meter__fill" :style="{ width: `${percent}%`, background: color ?? 'var(--cat-ink)' }" data-ui="meter-fill" />
  </span>
</template>

<style scoped>
.ui-meter {
  display: block;
  height: 8px;
  overflow: hidden;
  border: 1px solid var(--cat-ink);
  background: var(--cat-bg);
}

.ui-meter__fill { display: block; height: 100%; }
</style>
