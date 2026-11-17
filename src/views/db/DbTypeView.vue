<script setup lang="ts">
import { RouterView } from 'vue-router'
import EntryList from '@/components/db/EntryList.vue'
</script>

<template>
  <div class="cat-root dbt">
    <EntryList />
    <div class="dbt__detail">
      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="String(route.params.entryId ?? '')" />
      </RouterView>
    </div>
  </div>
</template>

<style scoped>
.dbt {
  display: flex;
  height: 100%;
  min-height: 0;
}
.dbt__detail {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
}
</style>
