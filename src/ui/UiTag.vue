<template>
  <span class="ui-tag" data-ui="tag"><slot /></span>
</template>

<style scoped>
.ui-tag {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-width: 100%;
  height: 20px;
  padding: 0 var(--cat-space-2);
  overflow: hidden;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-mono);
  letter-spacing: 0.04em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
