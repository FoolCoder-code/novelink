<template>
  <ul class="ui-rows" data-ui="rows" data-ui-flow><slot /></ul>
</template>

<style scoped>
.ui-rows {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
