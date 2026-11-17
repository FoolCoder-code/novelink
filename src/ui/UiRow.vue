<script setup lang="ts">
// A row with a meter is its own kind, so rows of different shapes are not compared with each other.
import { useSlots } from 'vue'

const slots = useSlots()
</script>

<template>
  <li class="ui-row" :class="{ 'ui-row--meter': !!slots.meter }" :data-ui="slots.meter ? 'row:meter' : 'row'">
    <span class="ui-row__main" data-ui="row-main"><slot /></span>
    <span v-if="slots.meter" class="ui-row__meter"><slot name="meter" /></span>
    <span v-if="slots.end" class="ui-row__end" data-ui="row-end"><slot name="end" /></span>
  </li>
</template>

<style scoped>
.ui-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--cat-space-2);
  margin: 0;
  font-size: var(--cat-text-md);
}

.ui-row--meter {
  display: grid;
  grid-template-columns: minmax(96px, 160px) minmax(0, 1fr) 48px;
  align-items: center;
  gap: var(--cat-space-3);
}

.ui-row__main {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-2);
  min-width: 0;
}

.ui-row__end {
  flex: none;
  color: var(--cat-sub);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono);
  font-variant-numeric: tabular-nums;
  text-align: end;
}
</style>
