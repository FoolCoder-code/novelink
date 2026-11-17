<script setup lang="ts">
defineProps<{ label: string; value: string; note?: string }>()
</script>

<template>
  <li class="ui-stat" data-ui="stat">
    <span class="ui-stat__label">{{ label }}</span>
    <strong class="ui-stat__value" data-ui="stat-value">{{ value }}</strong>
    <span v-if="note" class="ui-stat__note" data-ui="stat-note">{{ note }}</span>
  </li>
</template>

<style scoped>
.ui-stat {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-1);
  min-width: 0;
  padding: var(--cat-space-3) var(--cat-space-4);
}

.ui-stat__label,
.ui-stat__note {
  color: var(--cat-sub);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono);
}

.ui-stat__value {
  font: 400 22px / 1.2 var(--cat-font-mono);
  font-variant-numeric: tabular-nums;
}
</style>
