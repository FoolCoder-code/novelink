<template>
  <div class="ui-grid" data-ui="grid" data-ui-flow><slot /></div>
</template>

<style scoped>
/* As many columns as fit at 240px or wider; fewer on a narrow window, down to one. */
.ui-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--cat-space-3); align-items: start; }
</style>
