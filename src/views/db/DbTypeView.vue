<script setup lang="ts">
import { RouterView } from 'vue-router'
import EntryList from '@/components/db/EntryList.vue'
</script>

<template>
  <div class="dbt">
    <EntryList />
    <div class="nl-glass nl-glass--panel dbt__detail">
      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="String(route.params.entryId ?? '')" />
      </RouterView>
    </div>
  </div>
</template>

<style scoped>
.dbt {
  display: flex;
  gap: var(--space-3);
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  padding: var(--space-3);
}
.dbt__detail {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
  border-radius: var(--radius-lg);
}
</style>
