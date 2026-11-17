<script setup lang="ts">
// Count | text | chevron. An empty group uses the same grid, so its text lines up with the others.
import UiIcon from './UiIcon.vue'

withDefaults(defineProps<{ title: string; expandable?: boolean }>(), { expandable: true })
</script>

<template>
  <div class="ui-disclosure" data-ui="disclosure" data-ui-flow>
    <details v-if="expandable">
      <summary class="ui-disclosure__head" data-ui="disclosure-head">
        <span class="ui-disclosure__lead" data-ui="disclosure-lead"><slot name="lead" /></span>
        <span>{{ title }}</span>
        <UiIcon name="chevron-right" class="ui-disclosure__chevron" />
      </summary>
      <div class="ui-disclosure__body"><slot /></div>
    </details>
    <p v-else class="ui-disclosure__head" data-ui="disclosure-head">
      <span class="ui-disclosure__lead" data-ui="disclosure-lead"><slot name="lead" /></span>
      <span>{{ title }}</span>
    </p>
  </div>
</template>

<style scoped>
.ui-disclosure__head {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 16px;
  align-items: center;
  gap: var(--cat-space-2);
  margin: 0;
  text-align: start;
}

summary.ui-disclosure__head { cursor: pointer; list-style: none; }
summary.ui-disclosure__head::-webkit-details-marker { display: none; }

.ui-disclosure__lead { font: 400 var(--cat-text-md) / 1.3 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.ui-disclosure__chevron { color: var(--cat-sub); }
details[open] .ui-disclosure__chevron { transform: rotate(90deg); }
.ui-disclosure__body { margin-top: var(--cat-space-2); padding-left: var(--cat-space-5); }
</style>
