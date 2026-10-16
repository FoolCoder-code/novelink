<script setup lang="ts">
import { computed } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppShell from '@/components/shell/AppShell.vue'
import { useShortcut } from '@/composables/useShortcut'
import { currentNavId, navigationFor, type NavScope } from '@/shell/navigation'

const route = useRoute()
const router = useRouter()

const scope = computed<NavScope>(() => (route.path.startsWith('/group') ? 'group' : 'project'))
const nav = computed(() => navigationFor(scope.value))
const current = computed(() => currentNavId(scope.value, route.path))

// Command palette lands in a later task.
function openPalette() {}

function navigate(id: string) {
  const item = [...nav.value.top, ...nav.value.bottom].find((i) => i.id === id)
  if (item) void router.push(item.to)
}

useShortcut('mod+k', openPalette)
</script>

<template>
  <AppShell
    :nav-top="nav.top"
    :nav-bottom="nav.bottom"
    :current="current"
    :saved="true"
    :scope="scope === 'group' ? 'GROUP' : undefined"
    @navigate="navigate"
    @search="openPalette"
  >
    <RouterView />
  </AppShell>
</template>
