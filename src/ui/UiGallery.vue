<script setup lang="ts">
import './tokens.css'
import './base.css'
import { useLabel } from '@/i18n/label'
import UiButton from './UiButton.vue'

const label = useLabel()

const themes = [
  { id: 'light', name: () => label('日間', 'Day') },
  { id: 'dark', name: () => label('目錄', 'Catalogue') },
] as const
const variants = ['primary', 'secondary', 'ghost'] as const
const states = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'active', name: () => label('按下', 'Pressed'), cls: 'is-active' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
  { id: 'loading', name: () => label('載入中', 'Loading'), loading: true },
] as const
</script>

<template>
  <main class="gallery" :aria-label="label('介面元件庫', 'UI gallery')">
    <h1 class="gallery__title">{{ label('介面元件庫(僅開發用)', 'UI gallery (development only)') }}</h1>
    <div class="gallery__themes">
      <section v-for="theme in themes" :key="theme.id" class="cat-root gallery__panel" :data-theme="theme.id" :aria-label="theme.name()">
        <h2 class="gallery__heading">{{ theme.name() }}</h2>
        <h3 class="gallery__group">{{ label('按鈕', 'Button') }}</h3>
        <div v-for="variant in variants" :key="variant" class="gallery__row">
          <UiButton
            v-for="state in states"
            :key="state.id"
            :variant="variant"
            :class="'cls' in state ? state.cls : undefined"
            :disabled="'disabled' in state ? state.disabled : false"
            :loading="'loading' in state ? state.loading : false"
          >{{ state.name() }}</UiButton>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.gallery {
  padding: var(--cat-space-5);
}

.gallery__title {
  margin: 0 0 var(--cat-space-4);
  font-size: var(--cat-text-lg);
}

.gallery__themes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--cat-space-4);
}

@media (max-width: 1100px) {
  .gallery__themes {
    grid-template-columns: minmax(0, 1fr);
  }
}

.gallery__panel {
  padding: var(--cat-space-5);
  border: 1px solid var(--cat-line);
}

.gallery__heading {
  margin: 0 0 var(--cat-space-4);
  font-size: var(--cat-text-lg);
  font-weight: 700;
}

.gallery__group {
  margin: 0 0 var(--cat-space-3);
  color: var(--cat-sub);
  font-size: var(--cat-text-md);
  font-weight: 500;
}

.gallery__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cat-space-3);
  margin-bottom: var(--cat-space-4);
}
</style>
