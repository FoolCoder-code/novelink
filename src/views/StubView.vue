<script setup lang="ts">
import { useRoute } from 'vue-router'
import { useLabel } from '@/i18n/label'

const route = useRoute()
const label = useLabel()
</script>

<template>
  <section class="stub">
    <h1>{{ route.meta.title }}</h1>
    <p>{{ label('尚未實作', 'Not implemented yet') }}</p>
  </section>
</template>

<style scoped>
.stub { padding: var(--space-4); }
.stub p { color: var(--ink-muted); }
</style>
