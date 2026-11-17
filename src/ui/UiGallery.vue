<script setup lang="ts">
import './tokens.css'
import './base.css'
import { useLabel } from '@/i18n/label'
import { ref } from 'vue'
import UiButton from './UiButton.vue'
import { ICONS, type IconName } from './icons'
import UiIcon from './UiIcon.vue'
import UiIconButton from './UiIconButton.vue'
import UiInput from './UiInput.vue'
import UiSelect from './UiSelect.vue'
import UiSlider from './UiSlider.vue'
import UiSwitch from './UiSwitch.vue'
import UiTabs from './UiTabs.vue'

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

const switchStates = [
  { id: 'off', name: () => label('關', 'Off'), on: false },
  { id: 'on', name: () => label('開', 'On'), on: true },
  { id: 'hover', name: () => label('懸停', 'Hover'), on: false, cls: 'is-hover' },
  { id: 'focus', name: () => label('焦點', 'Focus'), on: true, cls: 'is-focus' },
  { id: 'disabled-off', name: () => label('停用(關)', 'Disabled off'), on: false, disabled: true },
  { id: 'disabled-on', name: () => label('停用(開)', 'Disabled on'), on: true, disabled: true },
] as const
const iconStates = [
  { id: 'default', name: () => label('預設', 'Default') },
  { id: 'hover', name: () => label('懸停', 'Hover'), cls: 'is-hover' },
  { id: 'active', name: () => label('按下', 'Pressed'), cls: 'is-active' },
  { id: 'focus', name: () => label('焦點', 'Focus'), cls: 'is-focus' },
  { id: 'disabled', name: () => label('停用', 'Disabled'), disabled: true },
] as const
const iconNames = Object.keys(ICONS) as IconName[]

const view = ref('plot')
const viewTabs = [
  { id: 'plot', label: '線圖' },
  { id: 'list', label: '清單' },
]
const scaleTabs = [
  { id: 'hour', label: '時' },
  { id: 'day', label: '日' },
  { id: 'month', label: '月' },
  { id: 'year', label: '年', disabled: true },
]
const scale = ref('month')
const pulse = ref(false)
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
        <h3 class="gallery__group">{{ label('開關', 'Switch') }}</h3>
        <div class="gallery__fields">
          <div v-for="state in switchStates" :key="state.id" class="gallery__field gallery__field--inline">
            <UiSwitch
              :id="`${theme.id}-switch-${state.id}`"
              :model-value="state.on"
              :class="'cls' in state ? state.cls : undefined"
              :disabled="'disabled' in state ? state.disabled : false"
            />
            <label :for="`${theme.id}-switch-${state.id}`">{{ state.name() }}</label>
          </div>
          <div class="gallery__field gallery__field--inline">
            <UiSwitch :id="`${theme.id}-switch-pulse`" v-model="pulse" />
            <label :for="`${theme.id}-switch-pulse`">{{ label('脈衝線', 'Pulse lines') }}</label>
          </div>
        </div>
        <h3 class="gallery__group">{{ label('分頁', 'Tabs') }}</h3>
        <div class="gallery__row">
          <UiTabs v-model="view" :tabs="viewTabs" :label="label('檢視', 'View')" />
          <UiTabs v-model="scale" :tabs="scaleTabs" :label="label('尺度', 'Scale')" />
        </div>
        <h3 class="gallery__group">{{ label('圖示', 'Icons') }}</h3>
        <div class="gallery__row">
          <span v-for="name in iconNames" :key="name" class="gallery__icon">
            <UiIcon :name="name" :size="20" />
            <span>{{ name }}</span>
          </span>
        </div>
        <h3 class="gallery__group">{{ label('圖示按鈕', 'Icon button') }}</h3>
        <div class="gallery__row">
          <UiIconButton
            v-for="state in iconStates"
            :key="state.id"
            icon="plus"
            :label="`${label('新增', 'Add')} · ${state.name()}`"
            :class="'cls' in state ? state.cls : undefined"
            :disabled="'disabled' in state ? state.disabled : false"
          />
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

.gallery__field--inline {
  flex-direction: row;
  align-items: center;
  gap: var(--cat-space-3);
}

.gallery__icon {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-2);
  font-size: var(--cat-text-sm);
}

.gallery__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cat-space-3);
  margin-bottom: var(--cat-space-4);
}
</style>
