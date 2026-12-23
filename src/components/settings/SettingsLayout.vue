<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import SettingsNav, { type SettingsNavItem } from './SettingsNav.vue'

const props = defineProps<{
  navTitle: string
  title: string
  items: SettingsNavItem[]
  /** The id of the open page. */
  current: string
  /** The global settings: pages of one route, with no way to themselves at the foot. */
  global?: boolean
  /** Takes the whole width, for a page with columns of its own. */
  wide?: boolean
}>()

const label = useLabel()

// A link from elsewhere can open a page far down the tree. The test DOM cannot scroll.
const nav = ref<HTMLElement | null>(null)
const showCurrent = () => nav.value?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
onMounted(showCurrent)
watch(() => props.current, showCurrent, { flush: 'post' })
</script>

<template>
  <div class="nl-settings-layout">
    <aside class="nl-glass nl-glass--panel nl-settings-layout__aside">
      <h2 class="nl-settings-layout__nav-title">{{ navTitle }}</h2>
      <nav ref="nav" :aria-label="navTitle" class="nl-settings-layout__nav nl-scroll">
        <SettingsNav :items="items" :current="current" :replace="global" />
      </nav>
      <div v-if="!global" class="nl-settings-layout__foot">
        <SettingsNav :items="[{ id: 'global', to: '/settings/global', label: label('全域設定', 'Global settings') }]" current="" />
      </div>
    </aside>

    <main class="nl-glass nl-glass--panel nl-settings-layout__main">
      <header class="nl-settings-layout__head" :class="{ 'nl-settings-layout__head--wide': wide }">
        <h1 class="nl-settings-layout__title">{{ title }}</h1>
        <div class="nl-settings-layout__actions">
          <slot name="actions" />
        </div>
      </header>
      <div class="nl-settings-layout__body" :class="{ 'nl-settings-layout__body--wide': wide }">
        <slot />
      </div>
    </main>
  </div>
</template>

<style scoped>
.nl-settings-layout {
  display: flex;
  height: 100%;
  min-height: 0;
  gap: var(--space-3);
  padding: var(--space-3);
}

.nl-settings-layout__aside {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 220px;
  border-radius: var(--radius-lg);
}

.nl-settings-layout__nav-title {
  margin: 0;
  padding: 12px 16px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings-layout__nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px 8px;
}

.nl-settings-layout__foot {
  padding: 8px;
  border-top: 1px solid var(--border);
}

.nl-settings-layout__main {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 20px 28px;
  border-radius: var(--radius-lg);
}

.nl-settings-layout__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  max-width: 760px;
  margin-bottom: 24px;
}

.nl-settings-layout__title {
  margin: 0;
  font-size: 24px;
  line-height: 32px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings-layout__actions {
  display: flex;
  gap: 8px;
}

/* Every page is a stack of cards of one width, with the same space between them. */
.nl-settings-layout__body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 760px;
}

.nl-settings-layout__head--wide,
.nl-settings-layout__body--wide {
  max-width: none;
}
</style>
