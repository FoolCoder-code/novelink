<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useLabel } from '@/i18n/label'
import { navigationFor, type NavScope } from '@/shell/navigation'

const route = useRoute()
const label = useLabel()

// Route meta is merged once per navigation, so the title is looked up from the nav item to follow language changes.
const title = computed(() => {
  const scope: NavScope = route.path.startsWith('/group') ? 'group' : 'project'
  const { top, bottom } = navigationFor(scope)
  return [...top, ...bottom].find((item) => item.to === route.path)?.label ?? String(route.meta.title ?? '')
})
</script>

<template>
  <section class="stub">
    <h1>{{ title }}</h1>
    <p>{{ label('尚未實作', 'Not implemented yet') }}</p>
  </section>
</template>

<style scoped>
.stub { padding: var(--space-4); }
.stub p { color: var(--ink-muted); }
</style>
