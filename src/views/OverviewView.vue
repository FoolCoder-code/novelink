<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import { useThemeStore } from '@/stores/theme'
const theme = useThemeStore()
const label = useLabel()
</script>

<template>
  <main class="boot">
    <h1>Novelink</h1>
    <p class="mono">{{ label('環境就緒', 'env ready') }}</p>
    <button class="nl-btn" @click="theme.choice = theme.choice === 'dark' ? 'light' : 'dark'">
      {{ label('切換主題', 'Theme') }}
    </button>
  </main>
</template>

<style scoped>
.boot { display: grid; place-content: center; gap: var(--space-4); height: 100%; justify-items: center; }
.mono { font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
</style>
