<script setup lang="ts">
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section class="stub">
    <h1>{{ route.meta.title }}</h1>
    <p>尚未實作 Not implemented yet</p>
  </section>
</template>

<style scoped>
.stub { padding: var(--space-4); }
.stub p { color: var(--ink-muted); }
</style>
