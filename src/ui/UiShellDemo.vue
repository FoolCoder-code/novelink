<script setup lang="ts">
import './tokens.css'
import './base.css'
import { ref } from 'vue'
import { useLabel } from '@/i18n/label'
import UiButton from './UiButton.vue'
import UiIconButton from './UiIconButton.vue'
import UiInput from './UiInput.vue'
import UiPageHeader from './UiPageHeader.vue'
import UiPanel from './UiPanel.vue'
import UiShell from './UiShell.vue'
import UiTabs from './UiTabs.vue'

const label = useLabel()
const themes = [
  { id: 'light', name: () => label('日間', 'Day') },
  { id: 'dark', name: () => label('目錄', 'Catalogue') },
] as const
const view = ref('plot')
const tabs = [
  { id: 'plot', label: label('線圖', 'Plot') },
  { id: 'list', label: label('清單', 'List') },
]
const groups = [
  { name: label('主線', 'Main'), items: [label('抵達港口', 'Arrival'), label('海關盤查', 'Customs')] },
  { name: label('支線', 'Side'), items: [label('舊信', 'Old letter')] },
]
</script>

<template>
  <div class="shell-demo">
    <h1 class="shell-demo__title">{{ label('共用版型', 'Shared layouts') }}</h1>
    <section v-for="theme in themes" :key="theme.id" class="cat-root shell-demo__frame" :data-theme="theme.id" :aria-label="theme.name()">
      <UiShell :sidebar-label="label('索引', 'Index')" :inspector-label="label('細節', 'Details')">
        <template #rail>
          <UiIconButton icon="search" :label="label('搜尋', 'Search')" />
          <UiIconButton icon="plus" :label="label('新增', 'Add')" />
        </template>
        <template #sidebar>
          <UiInput type="search" :aria-label="label('搜尋事件', 'Search events')" />
          <div v-for="group in groups" :key="group.name" class="shell-demo__group">
            <h2 class="shell-demo__group-name">{{ group.name }}</h2>
            <UiButton v-for="item in group.items" :key="item" variant="ghost" class="shell-demo__item">{{ item }}</UiButton>
          </div>
        </template>
        <UiPageHeader :title="label('時間軸', 'Timeline')">
          <template #actions>
            <UiTabs v-model="view" :tabs="tabs" :label="label('檢視', 'View')" />
            <UiButton variant="primary">{{ label('新增事件', 'Add event') }}</UiButton>
          </template>
        </UiPageHeader>
        <div class="shell-demo__content">
          <UiPanel :title="label('本週', 'This week')">{{ label('三個事件,一處衝突。', 'Three events, one conflict.') }}</UiPanel>
          <UiPanel :title="label('備註', 'Notes')">{{ label('每個事件都在它的那條線上。', 'Every event sits on its line.') }}</UiPanel>
        </div>
        <template #inspector>
          <UiPanel :title="label('海關盤查', 'Customs')">{{ label('與海關署衝突。', 'Conflicts with the customs office.') }}</UiPanel>
        </template>
        <template #status>{{ label('已儲存', 'Saved') }}</template>
      </UiShell>
    </section>
  </div>
</template>

<style scoped>
.shell-demo { padding: var(--cat-space-5); }
.shell-demo__title { margin: 0 0 var(--cat-space-4); font-size: var(--cat-text-lg); }
.shell-demo__frame { height: 420px; margin-bottom: var(--cat-space-5); }
.shell-demo__group { display: flex; flex-direction: column; gap: var(--cat-space-1); margin-top: var(--cat-space-4); }
.shell-demo__group-name { margin: 0; color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.shell-demo__item { justify-content: flex-start; }
.shell-demo__content { display: flex; flex-direction: column; gap: var(--cat-space-3); padding: var(--cat-space-4); }
</style>
