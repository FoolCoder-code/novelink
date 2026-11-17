<script setup lang="ts">
// One ruled strip, with a line between the figures; not a wall of cards.
</script>

<template>
  <ul class="ui-stats" data-ui="stats" data-ui-flow><slot /></ul>
</template>

<style scoped>
.ui-stats {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  list-style: none;
}

.ui-stats > :deep(* + *) { border-left: 1px solid var(--cat-line); }

/* A narrow strip wraps to two rows instead of squeezing its figures. */
@container (max-width: 520px) {
  .ui-stats { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ui-stats > :deep(*) { border-left: 0; border-top: 1px solid var(--cat-line); }
}
</style>
