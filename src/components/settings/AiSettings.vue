<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import UiPanel from '@/ui/UiPanel.vue'
import UiTabs from '@/ui/UiTabs.vue'

type SubKey = 'advisor' | 'mcp'

const label = useLabel()
const active = ref<SubKey>('advisor')

const subs = computed<{ key: SubKey; text: string }[]>(() => [
  { key: 'advisor', text: 'Advisor' },
  { key: 'mcp', text: 'MCP' },
])
</script>

<template>
  <div class="nl-ai">
    <UiTabs
      :model-value="active"
      :tabs="subs.map((sub) => ({ id: sub.key, label: sub.text, domId: `settings-ai-tab-${sub.key}`, panel: `settings-ai-panel-${sub.key}` }))"
      :label="label('AI 子分頁', 'AI sub-tabs')"
      @update:model-value="active = $event as SubKey"
    />

    <div
      id="settings-ai-panel-advisor"
      v-show="active === 'advisor'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-ai-tab-advisor"
    >
      <UiPanel
        heading-id="settings-ai-advisor"
        title="Advisor"
        :subtitle="label('在寫作頁選取文字，送給遠端代理', 'Send selected writing text to a remote agent')"
      >
        <template #foot>{{ label('尚未啟用', 'Not active yet') }}</template>
      </UiPanel>
    </div>
    <div
      id="settings-ai-panel-mcp"
      v-show="active === 'mcp'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-ai-tab-mcp"
    >
      <UiPanel
        heading-id="settings-ai-mcp"
        title="MCP"
        :subtitle="label('把條目與關係開放給外部代理', 'Expose entries and relations to external agents')"
      >
        <template #foot>{{ label('尚未啟用', 'Not active yet') }}</template>
      </UiPanel>
    </div>
  </div>
</template>

<style scoped>
.nl-ai { display: flex; flex-direction: column; gap: var(--cat-space-4); max-width: 640px; }
</style>
