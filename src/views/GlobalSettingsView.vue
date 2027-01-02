<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AboutSettings from '@/components/settings/AboutSettings.vue'
import AutosaveSettings from '@/components/settings/AutosaveSettings.vue'
import BackgroundSettings from '@/components/settings/BackgroundSettings.vue'
import DateFormatSettings from '@/components/settings/DateFormatSettings.vue'
import DefaultPaths from '@/components/settings/DefaultPaths.vue'
import DensitySwitch from '@/components/settings/DensitySwitch.vue'
import DeveloperSettings from '@/components/settings/DeveloperSettings.vue'
import EditorDefaultsSettings from '@/components/settings/EditorDefaultsSettings.vue'
import EditorFontSizeSwitch from '@/components/settings/EditorFontSizeSwitch.vue'
import EntryDefaultsSettings from '@/components/settings/EntryDefaultsSettings.vue'
import FileUpdatesSettings from '@/components/settings/FileUpdatesSettings.vue'
import FontSizeSwitch from '@/components/settings/FontSizeSwitch.vue'
import GraphPerformanceSetting from '@/components/settings/GraphPerformanceSetting.vue'
import InterfaceLevelSettings from '@/components/settings/InterfaceLevelSettings.vue'
import KeybindSettings from '@/components/settings/KeybindSettings.vue'
import LanguageSwitch from '@/components/settings/LanguageSwitch.vue'
import LayoutSettings from '@/components/settings/LayoutSettings.vue'
import MentionStyleSwitch from '@/components/settings/MentionStyleSwitch.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import type { SettingsNavItem } from '@/components/settings/SettingsNav.vue'
import SlotPresetsSettings from '@/components/settings/SlotPresetsSettings.vue'
import SnapshotSettings from '@/components/settings/SnapshotSettings.vue'
import StatusFlashSetting from '@/components/settings/StatusFlashSetting.vue'
import ThemeSwitch from '@/components/settings/ThemeSwitch.vue'
import TimelineFoldSetting from '@/components/settings/TimelineFoldSetting.vue'
import TimelineEventStyleSetting from '@/components/settings/TimelineEventStyleSetting.vue'
import TimelineRowGapSwitch from '@/components/settings/TimelineRowGapSwitch.vue'
import WordCountSettings from '@/components/settings/WordCountSettings.vue'
import { useLabel } from '@/i18n/label'

const route = useRoute()
const label = useLabel()

const page = (id: string, text: string) => ({ id, label: text, to: { path: '/settings/global', query: { tab: id } } })

/** From what every user meets first to what few need. The pages below stand in the same order. */
const items = computed<SettingsNavItem[]>(() => [
  {
    id: 'group-general',
    label: label('一般', 'General'),
    children: [
      page('locations', label('檔案位置', 'File locations')),
      page('updates', label('更新', 'Updates')),
      page('language', label('語言與日期', 'Language and date')),
    ],
  },
  {
    id: 'group-behavior',
    label: label('行為', 'Behavior'),
    children: [
      page('panels', label('面板與專注模式', 'Panels and focus mode')),
      page('timeline-behavior', label('時間軸操作', 'Timeline behavior')),
      page('graph', label('關係圖效能', 'Graph performance')),
      page('keybinds', label('快捷鍵', 'Keybinds')),
    ],
  },
  {
    id: 'group-appearance',
    label: label('外觀', 'Appearance'),
    children: [
      page('interface', label('介面', 'Interface')),
      page('theme', label('主題與背景', 'Theme and background')),
      page('text', label('文字大小', 'Text size')),
      page('timeline-look', label('時間軸外觀', 'Timeline look')),
    ],
  },
  {
    id: 'group-writing',
    label: label('寫作與預設', 'Writing and defaults'),
    children: [
      page('editor', label('編輯器', 'Editor')),
      page('words', label('字數', 'Word count')),
      page('history', label('版本歷程', 'Version history')),
      page('entries', label('條目', 'Entries')),
      page('presets', label('欄位預設', 'Slot presets')),
    ],
  },
  { id: 'group-ai', label: 'AI', children: [page('advisor', 'Advisor'), page('mcp', 'MCP')] },
  page('about', label('關於', 'About')),
])

/** Pages that were split or merged, sent to the page that now holds most of what they had. */
const MOVED: Record<string, string> = { timeline: 'timeline-look', advanced: 'about' }
const pages = computed(() => items.value.flatMap((item) => item.children ?? [item]))
/** An unknown page opens 語言與日期, where the language is. */
const current = computed(() => {
  const tab = String(route.query.tab ?? '')
  const id = MOVED[tab] ?? tab
  return pages.value.find((item) => item.id === id) ?? pages.value.find((item) => item.id === 'language')!
})
const active = computed(() => current.value.id)
const title = computed(() => `${label('全域設定', 'Global settings')} · ${current.value.label}`)
</script>

<template>
  <SettingsLayout :nav-title="label('全域設定', 'Global')" :title="title" :items="items" :current="active" global>
    <!-- Hidden and not removed, so a half-filled form is still there on the way back. -->
    <div v-show="active === 'locations'" id="settings-page-locations" class="nl-settings-page">
      <DefaultPaths />
    </div>
    <div v-show="active === 'updates'" id="settings-page-updates" class="nl-settings-page">
      <FileUpdatesSettings />
    </div>
    <div v-show="active === 'language'" id="settings-page-language" class="nl-settings-page">
      <LanguageSwitch />
      <DateFormatSettings />
    </div>
    <div v-show="active === 'panels'" id="settings-page-panels" class="nl-settings-page">
      <LayoutSettings />
    </div>
    <div v-show="active === 'timeline-behavior'" id="settings-page-timeline-behavior" class="nl-settings-page">
      <TimelineFoldSetting />
    </div>
    <div v-show="active === 'graph'" id="settings-page-graph" class="nl-settings-page">
      <GraphPerformanceSetting />
    </div>
    <div v-show="active === 'keybinds'" id="settings-page-keybinds" class="nl-settings-page">
      <KeybindSettings />
    </div>
    <div v-show="active === 'interface'" id="settings-page-interface" class="nl-settings-page">
      <InterfaceLevelSettings />
      <DensitySwitch />
      <StatusFlashSetting />
    </div>
    <div v-show="active === 'theme'" id="settings-page-theme" class="nl-settings-page">
      <ThemeSwitch />
      <BackgroundSettings />
    </div>
    <div v-show="active === 'text'" id="settings-page-text" class="nl-settings-page">
      <FontSizeSwitch />
      <EditorFontSizeSwitch />
    </div>
    <div v-show="active === 'timeline-look'" id="settings-page-timeline-look" class="nl-settings-page">
      <TimelineRowGapSwitch />
      <TimelineEventStyleSetting />
    </div>
    <div v-show="active === 'editor'" id="settings-page-editor" class="nl-settings-page">
      <AutosaveSettings />
      <MentionStyleSwitch />
      <EditorDefaultsSettings />
    </div>
    <div v-show="active === 'words'" id="settings-page-words" class="nl-settings-page">
      <WordCountSettings />
    </div>
    <div v-show="active === 'history'" id="settings-page-history" class="nl-settings-page">
      <SnapshotSettings />
    </div>
    <div v-show="active === 'entries'" id="settings-page-entries" class="nl-settings-page">
      <EntryDefaultsSettings />
    </div>
    <div v-show="active === 'presets'" id="settings-page-presets" class="nl-settings-page">
      <SlotPresetsSettings />
    </div>
    <div v-show="active === 'advisor'" id="settings-page-advisor" class="nl-settings-page">
      <SettingsCard heading-id="settings-ai-advisor" title="Advisor" not-active>
        <p class="nl-settings-page__text">{{ label('在寫作頁選取文字，送給遠端代理', 'Send selected writing text to a remote agent') }}</p>
      </SettingsCard>
    </div>
    <div v-show="active === 'mcp'" id="settings-page-mcp" class="nl-settings-page">
      <SettingsCard heading-id="settings-ai-mcp" title="MCP" not-active>
        <p class="nl-settings-page__text">{{ label('把條目與關係開放給外部代理', 'Expose entries and relations to external agents') }}</p>
      </SettingsCard>
    </div>
    <div v-show="active === 'about'" id="settings-page-about" class="nl-settings-page">
      <AboutSettings />
      <DeveloperSettings />
    </div>
  </SettingsLayout>
</template>

<style scoped>
.nl-settings-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.nl-settings-page__text {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--ink);
}
</style>
