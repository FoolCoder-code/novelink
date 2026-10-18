<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'

type SubKey = 'advisor' | 'mcp'

const label = useLabel()
const active = ref<SubKey>('advisor')
const tablist = ref<HTMLElement>()

const subs = computed<{ key: SubKey; text: string }[]>(() => [
  { key: 'advisor', text: 'Advisor' },
  { key: 'mcp', text: 'MCP' },
])

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + subs.value.length) % subs.value.length
  active.value = subs.value[next]!.key
  await nextTick()
  tablist.value?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
}

function onKeydown(event: KeyboardEvent, index: number) {
  const step = keys[event.key]
  if (step === undefined) return
  event.preventDefault()
  void move(index, step)
}
</script>

<template>
  <div class="nl-ai">
    <div ref="tablist" class="nl-ai__tabs" role="tablist" :aria-label="label('AI 子分頁', 'AI sub-tabs')">
      <button
        v-for="(sub, index) in subs"
        :id="`settings-ai-tab-${sub.key}`"
        :key="sub.key"
        type="button"
        role="tab"
        class="nl-ai__tab"
        :aria-selected="active === sub.key"
        :aria-controls="`settings-ai-panel-${sub.key}`"
        :tabindex="active === sub.key ? 0 : -1"
        @click="active = sub.key"
        @keydown="onKeydown($event, index)"
      >
        {{ sub.text }}
      </button>
    </div>

    <div
      id="settings-ai-panel-advisor"
      v-show="active === 'advisor'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-ai-tab-advisor"
    >
      <SettingsCard
        heading-id="settings-ai-advisor"
        title="Advisor"
        :subtitle="label('在寫作頁選取文字，送給遠端代理', 'Send selected writing text to a remote agent')"
        not-active
      />
    </div>
    <div
      id="settings-ai-panel-mcp"
      v-show="active === 'mcp'"
      role="tabpanel"
      tabindex="0"
      aria-labelledby="settings-ai-tab-mcp"
    >
      <SettingsCard
        heading-id="settings-ai-mcp"
        title="MCP"
        :subtitle="label('把條目與關係開放給外部代理', 'Expose entries and relations to external agents')"
        not-active
      />
    </div>
  </div>
</template>

<style scoped>
.nl-ai {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 640px;
}

.nl-ai__tabs {
  display: flex;
  gap: 4px;
}

.nl-ai__tab {
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.nl-ai__tab[aria-selected='true'] {
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-ai__tab:hover {
  background: var(--surface-2);
}
</style>
