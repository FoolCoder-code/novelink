<script setup lang="ts">
import UiIconButton from './UiIconButton.vue'

defineProps<{ label: string; open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
</script>

<template>
  <div class="ui-menu" data-ui="menu" @keydown.esc="emit('update:open', false)">
    <UiIconButton
      icon="more"
      :label="label"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="emit('update:open', !open)"
    />
    <!-- Opened over the page, on purpose. -->
    <div v-if="open" class="ui-menu__list" role="menu" data-layered>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.ui-menu { position: relative; flex: none; }

.ui-menu__list {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  max-width: min(320px, 90vw);
  margin-top: var(--cat-space-1);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}
</style>
