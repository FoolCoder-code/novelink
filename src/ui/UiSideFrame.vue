<script setup lang="ts">
// A side list beside a titled main area. The side list is a slot: tabs for the global settings, links for project and group settings.
defineProps<{ navTitle: string; title: string }>()
</script>

<template>
  <div class="cat-root ui-side-frame" data-ui="side-frame">
    <aside class="ui-side-frame__nav" data-ui="side-frame-nav">
      <h2 class="ui-side-frame__nav-title">{{ navTitle }}</h2>
      <slot name="nav" />
      <div v-if="$slots['nav-foot']" class="ui-side-frame__foot" data-ui="side-frame-foot"><slot name="nav-foot" /></div>
    </aside>
    <main class="ui-side-frame__main" data-ui="side-frame-main">
      <header class="ui-side-frame__head">
        <h1 class="ui-side-frame__title">{{ title }}</h1>
        <div class="ui-side-frame__actions" data-ui="side-frame-actions"><slot name="actions" /></div>
      </header>
      <slot />
    </main>
  </div>
</template>

<style scoped>
.ui-side-frame { display: flex; height: 100%; min-height: 0; }

.ui-side-frame__nav {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--cat-space-3);
  box-sizing: border-box;
  width: 220px;
  padding: var(--cat-space-4);
  overflow: auto;
  border-right: 1px solid var(--cat-ink);
  background: var(--cat-panel);
}

.ui-side-frame__nav-title { margin: 0; color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.ui-side-frame__foot { margin-top: auto; padding-top: var(--cat-space-3); border-top: 1px solid var(--cat-line); }

.ui-side-frame__main { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--cat-space-4); min-width: 0; padding: var(--cat-space-4); overflow: auto; }
.ui-side-frame__head { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-3); }
.ui-side-frame__title { min-width: 0; margin: 0; font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans); }
.ui-side-frame__actions { display: flex; flex: none; align-items: center; gap: var(--cat-space-2); }
</style>
