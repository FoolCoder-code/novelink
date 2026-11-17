<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import UiSideFrame from '@/ui/UiSideFrame.vue'
import UiSideLinks from '@/ui/UiSideLinks.vue'

export interface SettingsNavItem {
  id: string
  to: string
  label: string
}

defineProps<{
  navTitle: string
  title: string
  items: SettingsNavItem[]
}>()

const label = useLabel()
</script>

<template>
  <UiSideFrame :nav-title="navTitle" :title="title">
    <template #nav>
      <UiSideLinks :items="items" :label="navTitle" />
    </template>
    <template #nav-foot>
      <UiSideLinks :items="[{ id: 'global', to: '/settings/global', label: label('全域設定', 'Global settings') }]" />
    </template>
    <template #actions><slot name="actions" /></template>
    <slot />
  </UiSideFrame>
</template>
