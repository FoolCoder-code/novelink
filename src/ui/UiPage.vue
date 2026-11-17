<script setup lang="ts">
// A page: the header over a body that holds its panels, in one column with one gap.
import UiPageHeader from './UiPageHeader.vue'

defineProps<{ title: string; caption?: string }>()
</script>

<template>
  <div class="cat-root ui-page" data-ui="page" data-ui-flow>
    <UiPageHeader :title="title" :caption="caption">
      <template #actions><slot name="actions" /></template>
    </UiPageHeader>
    <div class="ui-page__body" data-ui="page-body" data-ui-flow><slot /></div>
  </div>
</template>

<style scoped>
.ui-page { display: flex; flex-direction: column; min-height: 100%; container-type: inline-size; }
.ui-page__body { display: flex; flex-direction: column; gap: var(--cat-space-4); padding: var(--cat-space-4); }
</style>
