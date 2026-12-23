<script setup lang="ts">
import { ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import ItemRow from '@/components/ItemRow.vue'

/** A page, or a branch that only folds its pages away. */
export type SettingsNavItem =
  | { id: string; label: string; to: RouteLocationRaw; children?: undefined }
  | { id: string; label: string; to?: undefined; children: SettingsNavItem[] }

/** `replace` keeps a walk through the pages out of the history. */
defineProps<{ items: SettingsNavItem[]; current: string; replace?: boolean }>()

const folded = ref(new Set<string>())

function toggle(id: string) {
  const next = new Set(folded.value)
  if (!next.delete(id)) next.add(id)
  folded.value = next
}
</script>

<template>
  <ul class="nl-settings-nav" :class="{ 'nl-settings-nav--flat': !items.some((item) => item.children) }">
    <li v-for="item in items" :key="item.id">
      <template v-if="item.children">
        <ItemRow
          as="button"
          type="button"
          class="nl-settings-nav__row"
          :name="item.label"
          :aria-expanded="!folded.has(item.id)"
          :aria-current="folded.has(item.id) && item.children.some((child) => child.id === current) ? 'true' : undefined"
          @click="toggle(item.id)"
        >
          <template #leading>
            <component :is="folded.has(item.id) ? ChevronRight : ChevronDown" class="nl-settings-nav__fold" :size="16" :stroke-width="1.5" aria-hidden="true" />
          </template>
        </ItemRow>
        <SettingsNav v-if="!folded.has(item.id)" class="nl-settings-nav--in" :items="item.children" :current="current" :replace="replace" />
      </template>
      <RouterLink v-else v-slot="{ href, navigate }" :to="item.to" :replace="replace" custom>
        <ItemRow as="a" class="nl-settings-nav__row nl-settings-nav__page" :href="href" :name="item.label" :aria-current="item.id === current ? 'page' : undefined" @click="navigate" />
      </RouterLink>
    </li>
  </ul>
</template>

<style scoped>
.nl-settings-nav {
  margin: 0;
  padding: 0;
  list-style: none;
}

/* The names of the pages start under the name of their branch. */
.nl-settings-nav :deep(.nl-settings-nav__row) {
  gap: 4px;
  padding: 0 8px;
}

.nl-settings-nav :deep(.nl-settings-nav__page) {
  padding-left: 28px;
}

.nl-settings-nav--flat :deep(.nl-settings-nav__page) {
  padding-left: 8px;
}

.nl-settings-nav--in :deep(.nl-settings-nav__page) {
  padding-left: 44px;
}

.nl-settings-nav__fold {
  flex: none;
  color: var(--ink-muted);
}
</style>
