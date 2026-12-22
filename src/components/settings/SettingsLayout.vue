<script setup lang="ts">
import { useLabel } from '@/i18n/label'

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
  <div class="nl-settings-layout">
    <aside class="nl-glass nl-glass--panel nl-settings-layout__aside">
      <h2 class="nl-settings-layout__nav-title">{{ navTitle }}</h2>
      <nav :aria-label="navTitle" class="nl-settings-layout__nav">
        <ul class="nl-settings-layout__list">
          <li v-for="item in items" :key="item.id">
            <RouterLink :to="item.to" class="nl-settings-layout__link">{{ item.label }}</RouterLink>
          </li>
        </ul>
      </nav>
      <div class="nl-settings-layout__foot">
        <RouterLink to="/settings/global" class="nl-settings-layout__link">
          {{ label('全域設定', 'Global settings') }}
        </RouterLink>
      </div>
    </aside>

    <main class="nl-glass nl-glass--panel nl-settings-layout__main">
      <header class="nl-settings-layout__head">
        <h1 class="nl-settings-layout__title">{{ title }}</h1>
        <div class="nl-settings-layout__actions">
          <slot name="actions" />
        </div>
      </header>
      <slot />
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

.nl-settings-layout__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0 8px;
  list-style: none;
}

.nl-settings-layout__link {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  font-size: 13px;
  color: var(--ink);
  text-decoration: none;
}

.nl-settings-layout__link[aria-current='page'] {
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-settings-layout__link:hover {
  background: var(--surface-1);
}

.nl-settings-layout__foot {
  margin-top: auto;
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

@media (prefers-reduced-motion: reduce) {
  .nl-settings-layout__link {
    transition: none;
  }
}
</style>
