<script setup lang="ts">
import { RouterView } from 'vue-router'
import TypeSidebar from '@/components/db/TypeSidebar.vue'
import { useDbStore } from '@/stores/db'

const db = useDbStore()
void db.loadTypes()
void db.loadCounts()
</script>

<template>
  <Teleport defer to="#shell-sidebar">
    <TypeSidebar />
  </Teleport>
  <RouterView />
</template>
