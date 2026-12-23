<script setup lang="ts">
import { computed } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore, type InterfaceLevel } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
const levels = computed<{ id: InterfaceLevel; name: string; text: string }[]>(() => [
  { id: 'full', name: label('完整', 'Full'), text: label('顯示所有功能。', 'Every feature shows.') },
  { id: 'tidy', name: label('清爽', 'Tidy'), text: label('頁面都在，條目頁不顯示代號、欄位種類等標記。', 'Every page stays. Entries show no handles or field kinds.') },
  {
    id: 'simple',
    name: label('精簡', 'Simple'),
    text: label('只有概覽、寫作與設定庫，寫作只用卷與章。空的欄位收起來，關係不要求別名。', 'Overview, writing and DB, with volumes and chapters. Empty fields fold away, and relations ask for no aliases.'),
  },
  { id: 'minimal', name: label('極簡', 'Minimal'), text: label('再少一點：沒有別名，也不列出空的欄位。', 'Less again: no aliases, and empty fields are not listed.') },
])
</script>

<template>
  <SettingsCard
    heading-id="settings-interface-level"
    :title="label('介面程度', 'How much shows')"
    :info="label('只改變顯示的內容，不會刪除資料，隨時可以切回來。藏起來的頁面仍可用 Ctrl+K 開啟。', 'Only what shows changes. No data is deleted, and you can switch back at any time. Ctrl+K still opens hidden pages.')"
  >
    <div class="nl-levels" role="radiogroup" aria-labelledby="settings-interface-level">
      <label v-for="level in levels" :key="level.id" class="nl-levels__item">
        <input
          type="radio"
          name="interface-level"
          :value="level.id"
          :checked="settings.interfaceLevel === level.id"
          :aria-describedby="`interface-level-${level.id}`"
          @change="settings.setInterfaceLevel(level.id)"
        />
        <span>
          {{ level.name }}
          <span :id="`interface-level-${level.id}`" class="nl-levels__text">{{ level.text }}</span>
        </span>
      </label>
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-levels { display: grid; gap: var(--space-1); }
.nl-levels__item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--space-3);
  align-items: baseline;
  padding: var(--space-2) var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  color: var(--ink);
  font-size: 14px;
  cursor: pointer;
}
.nl-levels__item:hover { background: var(--surface-1); }
.nl-levels__item:has(:checked) { border-color: var(--accent); background: var(--accent-tint); }
.nl-levels__item input { margin: 0; accent-color: var(--accent); }
.nl-levels__item input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.nl-levels__text { display: block; color: var(--ink-muted); font-size: 13px; }
</style>
