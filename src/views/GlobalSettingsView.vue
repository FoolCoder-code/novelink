<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AboutSettings from '@/components/settings/AboutSettings.vue'
import AiSettings from '@/components/settings/AiSettings.vue'
import BackgroundSettings from '@/components/settings/BackgroundSettings.vue'
import DeveloperSettings from '@/components/settings/DeveloperSettings.vue'
import EditorDefaultsSettings from '@/components/settings/EditorDefaultsSettings.vue'
import EditorFontSizeSwitch from '@/components/settings/EditorFontSizeSwitch.vue'
import FileUpdatesSettings from '@/components/settings/FileUpdatesSettings.vue'
import FontSizeSwitch from '@/components/settings/FontSizeSwitch.vue'
import GeneralSettings from '@/components/settings/GeneralSettings.vue'
import KeybindSettings from '@/components/settings/KeybindSettings.vue'
import LanguageSwitch from '@/components/settings/LanguageSwitch.vue'
import MentionStyleSwitch from '@/components/settings/MentionStyleSwitch.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SlotPresetsSettings from '@/components/settings/SlotPresetsSettings.vue'
import SnapshotSettings from '@/components/settings/SnapshotSettings.vue'
import GraphPerformanceSetting from '@/components/settings/GraphPerformanceSetting.vue'
import TimelineFoldSetting from '@/components/settings/TimelineFoldSetting.vue'
import TimelineRowGapSwitch from '@/components/settings/TimelineRowGapSwitch.vue'
import ThemeSwitch from '@/components/settings/ThemeSwitch.vue'
import { useLabel } from '@/i18n/label'

type TabKey = 'general' | 'appearance' | 'editor' | 'presets' | 'keybinds' | 'files' | 'developer' | 'about' | 'ai'

const route = useRoute()
const router = useRouter()
const label = useLabel()
const tablist = ref<HTMLElement>()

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

/** Subpages of a tab, shown as a tree under it. Only the active tab expands. */
const appearanceSubs = computed(() => [
  { key: 'theme', text: label('主題與語言', 'Theme and language') },
  { key: 'text', text: label('文字', 'Text') },
  { key: 'background', text: label('背景與玻璃', 'Background and glass') },
  { key: 'timeline', text: label('時間軸', 'Timeline') },
  { key: 'graph', text: label('關係圖', 'Graph') },
])
const subs = computed(() => (active.value === 'appearance' ? appearanceSubs.value : []))
const activeSub = computed(() => subs.value.find((sub) => sub.key === route.query.sub)?.key ?? subs.value[0]?.key)

function selectSub(sub: string) {
  return router.replace({ query: { ...route.query, tab: active.value, sub } })
}

const active = computed<TabKey>(() => tabs.value.find((tab) => tab.key === route.query.tab)?.key ?? 'general')

const moves: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
}

function select(key: TabKey) {
  return router.replace({ query: { ...route.query, tab: key } })
}

function onKeydown(event: KeyboardEvent, index: number) {
  const move = moves[event.key]
  if (!move) return
  event.preventDefault()
  const next = move(index, tabs.value.length)
  void select(tabs.value[next]!.key)
  void nextTick(() => tablist.value?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus())
}
</script>

<template>
  <section class="nl-settings">
    <aside class="nl-glass nl-glass--panel nl-settings__aside">
      <h2 class="nl-settings__nav-title">{{ label('全域設定', 'Global') }}</h2>
      <div ref="tablist" class="nl-settings__tabs" role="tablist" aria-orientation="vertical" :aria-label="label('全域設定分頁', 'Global settings tabs')">
      <template v-for="(tab, index) in tabs" :key="tab.key">
        <button
          :id="`settings-tab-${tab.key}`"
          type="button"
          role="tab"
          class="nl-settings__tab"
          :aria-selected="active === tab.key"
          :aria-controls="`settings-panel-${tab.key}`"
          :tabindex="active === tab.key ? 0 : -1"
          @click="select(tab.key)"
          @keydown="onKeydown($event, index)"
        >
          {{ tab.text }}
        </button>
        <div v-if="active === tab.key && subs.length" class="nl-settings__subs" role="group" :aria-label="tab.text">
          <button
            v-for="sub in subs"
            :key="sub.key"
            type="button"
            class="nl-settings__tab nl-settings__sub"
            :aria-current="activeSub === sub.key ? 'page' : undefined"
            @click="selectSub(sub.key)"
          >
            {{ sub.text }}
          </button>
        </div>
      </template>
      </div>
    </aside>

    <main class="nl-glass nl-glass--panel nl-settings__main">
      <h1 class="nl-settings__title">{{ label('全域設定', 'Global settings') }}</h1>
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
      <div v-show="activeSub === 'theme'">
        <ThemeSwitch />
        <LanguageSwitch />
        <MentionStyleSwitch />
      </div>
      <div v-show="activeSub === 'text'">
        <FontSizeSwitch />
        <EditorFontSizeSwitch />
      </div>
      <div v-show="activeSub === 'background'">
        <BackgroundSettings />
      </div>
      <div v-show="activeSub === 'timeline'">
        <SettingsCard :title="label('時間軸', 'Timeline')" heading-id="settings-timeline">
          <TimelineRowGapSwitch />
          <TimelineFoldSetting />
        </SettingsCard>
      </div>
      <div v-show="activeSub === 'graph'">
        <SettingsCard :title="label('關係圖', 'Graph')" heading-id="settings-graph">
          <GraphPerformanceSetting />
        </SettingsCard>
      </div>
    </div>
    <div
      id="settings-panel-editor"
      v-show="active === 'editor'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-editor"
    >
      <EditorDefaultsSettings />
      <SnapshotSettings />
    </div>
    <div
      id="settings-panel-presets"
      v-show="active === 'presets'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-presets"
    >
      <SlotPresetsSettings />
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
      <FileUpdatesSettings />
    </div>
    <div
      id="settings-panel-developer"
      v-show="active === 'developer'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-developer"
    >
      <DeveloperSettings />
    </div>
    <div
      id="settings-panel-about"
      v-show="active === 'about'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-tab-about"
    >
      <AboutSettings />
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
    </main>
  </section>
</template>

<style scoped>
.nl-settings {
  display: flex;
  height: 100%;
  min-height: 0;
  gap: var(--space-3);
  padding: var(--space-3);
}

.nl-settings__aside {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 220px;
  border-radius: var(--radius-lg);
}

.nl-settings__nav-title {
  margin: 0;
  padding: 12px 16px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  color: var(--ink);
}

.nl-settings__tabs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 8px;
}

.nl-settings__tab {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.nl-settings__tab[aria-selected='true'] {
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-settings__subs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 0 4px 12px;
  padding-left: 8px;
  border-left: 1px solid var(--border);
}

.nl-settings__sub[aria-current='page'] {
  background: var(--surface-1);
  color: var(--ink);
  font-weight: 600;
}

.nl-settings__tab:hover {
  background: var(--surface-1);
}

.nl-settings__main {
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 20px 28px;
  border-radius: var(--radius-lg);
}

.nl-settings__title {
  margin: 0 0 24px;
  font-size: 24px;
  line-height: 32px;
  font-weight: 600;
  color: var(--ink);
}

@media (prefers-reduced-motion: reduce) {
  .nl-settings__tab {
    transition: none;
  }
}
</style>
