<script setup lang="ts">
export interface SideLink {
  id: string
  to: string
  label: string
}

defineProps<{ items: SideLink[]; label?: string }>()
</script>

<template>
  <ul class="ui-side-links" :aria-label="label" data-ui="side-links" data-ui-flow>
    <li v-for="item in items" :key="item.id">
      <RouterLink :to="item.to" class="ui-side-links__link" data-ui="side-link">{{ item.label }}</RouterLink>
    </li>
  </ul>
</template>

<style scoped>
.ui-side-links { display: flex; flex-direction: column; margin: 0; padding: 0; border: 1px solid var(--cat-ink); list-style: none; }
.ui-side-links li + li { border-top: 1px solid var(--cat-line-soft); }

.ui-side-links__link {
  display: block;
  padding: var(--cat-space-2) var(--cat-space-4);
  color: var(--cat-ink);
  font: 500 var(--cat-text-md) / 1.3 var(--cat-font-sans);
  text-decoration: none;
}

.ui-side-links__link:hover { background: var(--cat-line-soft); }
.ui-side-links__link[aria-current='page'] { background: var(--cat-sel); color: var(--cat-sel-ink); font-weight: 700; box-shadow: inset 0 -2px 0 var(--cat-sel-ink); }
.ui-side-links__link:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -4px; }
</style>
