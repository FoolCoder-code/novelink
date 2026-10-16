<script setup lang="ts">
import { useThemeStore } from '@/stores/theme'
const theme = useThemeStore()
const isDev = import.meta.env.DEV
</script>

<template>
  <main class="boot">
    <h1>Novelink</h1>
    <p class="mono">env ready · 環境就緒</p>
    <button class="nl-btn" @click="theme.choice = theme.choice === 'dark' ? 'light' : 'dark'">
      切換主題 Theme
    </button>
    <nav v-if="isDev" class="scope" aria-label="開發用範圍切換 Dev scope switch">
      <RouterLink class="nl-btn" to="/overview">專案 Project</RouterLink>
      <RouterLink class="nl-btn" to="/group/overview">群組 Group</RouterLink>
    </nav>
  </main>
</template>

<style scoped>
.boot { display: grid; place-content: center; gap: var(--space-4); height: 100%; justify-items: center; }
.mono { font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
.scope { display: flex; gap: var(--space-2); }
</style>
