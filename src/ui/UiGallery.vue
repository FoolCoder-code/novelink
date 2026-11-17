<script setup lang="ts">
import './tokens.css'
import './base.css'
import { useLabel } from '@/i18n/label'
import { ref } from 'vue'
import UiButton from './UiButton.vue'
import UiInput from './UiInput.vue'
import UiSelect from './UiSelect.vue'
import UiSlider from './UiSlider.vue'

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

const fieldStates = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
  { id: 'invalid', name: () => label('錯誤', 'Invalid'), invalid: true },
] as const
const sliderStates = fieldStates.filter((state) => state.id !== 'invalid')

const text = ref('林默')
const kind = ref('character')
const zoom = ref(60)
const kinds = [
  { value: 'character', name: () => label('角色', 'Character') },
  { value: 'place', name: () => label('地點', 'Place') },
  { value: 'event', name: () => label('事件', 'Event') },
]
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

        <h3 class="gallery__group">{{ label('輸入框', 'Input') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in fieldStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-input-${state.id}`">{{ state.name() }}</label>
            <UiInput
              :id="`${theme.id}-input-${state.id}`"
              v-model="text"
              :placeholder="label('搜尋標題', 'Search titles')"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
              :invalid="'invalid' in state ? state.invalid : false"
            />
          </div>
        </div>
        <h3 class="gallery__group">{{ label('選單', 'Select') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in fieldStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-select-${state.id}`">{{ state.name() }}</label>
            <UiSelect
              :id="`${theme.id}-select-${state.id}`"
              v-model="kind"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
              :invalid="'invalid' in state ? state.invalid : false"
            >
              <option v-for="option in kinds" :key="option.value" :value="option.value">{{ option.name() }}</option>
            </UiSelect>
          </div>
        </div>
        <h3 class="gallery__group">{{ label('滑桿', 'Slider') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in sliderStates" :key="state.id" class="gallery__field">
            <label :for="`${theme.id}-slider-${state.id}`">{{ state.name() }}</label>
            <UiSlider
              :id="`${theme.id}-slider-${state.id}`"
              v-model="zoom"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
            />
          </div>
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

.gallery__fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--cat-space-4);
  margin-bottom: var(--cat-space-4);
}

.gallery__field {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-1);
}

.gallery__field label {
  color: var(--cat-sub);
  font-size: var(--cat-text-sm);
}

.gallery__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cat-space-3);
  margin-bottom: var(--cat-space-4);
}
</style>
