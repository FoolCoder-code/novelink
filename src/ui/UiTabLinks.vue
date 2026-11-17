<script setup lang="ts">
import { RouterLink } from 'vue-router'

export interface TabLink {
  id: string
  to: string
  label: string
}

// Tabs that are pages: each is a link, and the current one says so with aria-current, as the entry tabs always did.
defineProps<{ links: TabLink[]; current: string; label: string }>()
</script>

<template>
  <nav class="ui-tab-links" :aria-label="label" data-ui="tab-links" data-ui-flow>
    <RouterLink
      v-for="link in links"
      :key="link.id"
      :to="link.to"
      class="ui-tab-link"
      :aria-current="link.id === current ? 'page' : undefined"
      data-ui="tab-link"
    >{{ link.label }}</RouterLink>
  </nav>
</template>

<style scoped>
.ui-tab-links { display: flex; flex-wrap: wrap; gap: var(--cat-space-1); min-width: 0; }
.ui-tab-link {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  min-height: var(--cat-control-h);
  padding: 0 var(--cat-space-4);
  color: var(--cat-ink);
  font: 500 var(--cat-text-md) / 1 var(--cat-font-sans);
  text-decoration: none;
  white-space: nowrap;
}
.ui-tab-link:hover { background: var(--cat-line-soft); }
.ui-tab-link[aria-current='page'] { background: var(--cat-sel); color: var(--cat-sel-ink); font-weight: 700; box-shadow: inset 0 -2px 0 var(--cat-sel-ink); }
.ui-tab-link:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -4px; }
</style>
