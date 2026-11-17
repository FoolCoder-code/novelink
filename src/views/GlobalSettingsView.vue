<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AboutSettings from '@/components/settings/AboutSettings.vue'
import AiSettings from '@/components/settings/AiSettings.vue'
import DeveloperSettings from '@/components/settings/DeveloperSettings.vue'
import EditorDefaultsSettings from '@/components/settings/EditorDefaultsSettings.vue'
import EditorFontSizeSwitch from '@/components/settings/EditorFontSizeSwitch.vue'
import FileUpdatesSettings from '@/components/settings/FileUpdatesSettings.vue'
import FontSizeSwitch from '@/components/settings/FontSizeSwitch.vue'
import GeneralSettings from '@/components/settings/GeneralSettings.vue'
import KeybindSettings from '@/components/settings/KeybindSettings.vue'
import LanguageSwitch from '@/components/settings/LanguageSwitch.vue'
import MentionStyleSwitch from '@/components/settings/MentionStyleSwitch.vue'
import SlotPresetsSettings from '@/components/settings/SlotPresetsSettings.vue'
import SnapshotSettings from '@/components/settings/SnapshotSettings.vue'
import TimelineRowGapSwitch from '@/components/settings/TimelineRowGapSwitch.vue'
import ThemeSwitch from '@/components/settings/ThemeSwitch.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSideFrame from '@/ui/UiSideFrame.vue'
import UiStack from '@/ui/UiStack.vue'
import UiTabs from '@/ui/UiTabs.vue'
import { useLabel } from '@/i18n/label'

type TabKey = 'general' | 'appearance' | 'editor' | 'presets' | 'keybinds' | 'files' | 'developer' | 'about' | 'ai'

const route = useRoute()
const router = useRouter()
const label = useLabel()

const tabs = computed<{ key: TabKey; text: string }[]>(() => [
  { key: 'general', text: label('一般', 'General') },
  { key: 'appearance', text: label('外觀', 'Appearance') },
  { key: 'editor', text: label('編輯器', 'Editor') },
  { key: 'presets', text: label('欄位預設', 'Slot presets') },
  { key: 'keybinds', text: label('快捷鍵', 'Keybinds') },
  { key: 'files', text: label('檔案與更新', 'Files & updates') },
  { key: 'developer', text: label('開發', 'Developer') },
  { key: 'about', text: label('關於', 'About') },
  { key: 'ai', text: 'AI' },
])

const active = computed<TabKey>(() => tabs.value.find((tab) => tab.key === route.query.tab)?.key ?? 'general')

function select(key: TabKey) {
  return router.replace({ query: { ...route.query, tab: key } })
}
</script>

<template>
  <UiSideFrame :nav-title="label('全域設定', 'Global')" :title="label('全域設定', 'Global settings')">
    <template #nav>
      <UiTabs
        :model-value="active"
        :tabs="tabs.map((tab) => ({ id: tab.key, label: tab.text, domId: `settings-tab-${tab.key}`, panel: `settings-panel-${tab.key}` }))"
        orientation="vertical"
        :label="label('全域設定分頁', 'Global settings tabs')"
        @update:model-value="select($event as TabKey)"
      />
    </template>
    <div
      id="settings-panel-general"
      v-show="active === 'general'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-general"
    >
      <GeneralSettings />
    </div>
    <div
      id="settings-panel-appearance"
      v-show="active === 'appearance'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-appearance"
    >
      <UiStack narrow>
        <ThemeSwitch />
        <LanguageSwitch />
        <MentionStyleSwitch />
        <FontSizeSwitch />
        <EditorFontSizeSwitch />
        <UiPanel :title="label('時間軸', 'Timeline')" heading-id="settings-timeline">
          <TimelineRowGapSwitch />
        </UiPanel>
      </UiStack>
    </div>
    <div
      id="settings-panel-editor"
      v-show="active === 'editor'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-editor"
    >
      <UiStack narrow>
        <EditorDefaultsSettings />
        <SnapshotSettings />
      </UiStack>
    </div>
    <div
      id="settings-panel-presets"
      v-show="active === 'presets'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-presets"
    >
      <UiStack narrow><SlotPresetsSettings /></UiStack>
    </div>
    <div
      id="settings-panel-keybinds"
      v-show="active === 'keybinds'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-keybinds"
    >
      <KeybindSettings />
    </div>
    <div
      id="settings-panel-files"
      v-show="active === 'files'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-files"
    >
      <UiStack narrow><FileUpdatesSettings /></UiStack>
    </div>
    <div
      id="settings-panel-developer"
      v-show="active === 'developer'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-developer"
    >
      <UiStack narrow><DeveloperSettings /></UiStack>
    </div>
    <div
      id="settings-panel-about"
      v-show="active === 'about'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-about"
    >
      <UiStack narrow><AboutSettings /></UiStack>
    </div>
    <div
      id="settings-panel-ai"
      v-show="active === 'ai'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-ai"
    >
      <AiSettings />
    </div>
  </UiSideFrame>
</template>
