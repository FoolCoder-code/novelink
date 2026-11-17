<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import '@/components/mentionStyle.css'
import { type MentionEffects, useMentionStyleStore } from '@/stores/mentionStyle'
import UiPanel from '@/ui/UiPanel.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'

const mentionStyle = useMentionStyleStore()
const label = useLabel()

const switches = computed<{ key: keyof MentionEffects; name: string }[]>(() => [
  { key: 'underline', name: label('底線', 'Underline') },
  { key: 'tint', name: label('底色', 'Tint') },
  { key: 'accent', name: label('強調色', 'Accent') },
])

const allOff = computed(() => Object.values(mentionStyle.effects).every((on) => !on))

const previewAttrs = computed(() => ({
  'data-mention-underline': mentionStyle.effects.underline ? 'on' : 'off',
  'data-mention-tint': mentionStyle.effects.tint ? 'on' : 'off',
  'data-mention-accent': mentionStyle.effects.accent ? 'on' : 'off',
}))
</script>

<template>
  <UiPanel heading-id="settings-mention-style" :title="label('提及樣式', 'Mention style')">
    <div class="nl-mention-style__stack">
      <span class="nl-mention-style__sample" v-bind="previewAttrs">
        <span class="mt-token">林默</span>把外套拉到下巴，<span class="mt-token">默</span>沒有回頭，<span class="mt-token is-missing">沈舟</span>還在碼頭等他。
      </span>
      <p v-if="allOff" class="nl-mention-style__notice">{{ label('提及將無法區分', 'Mentions become indistinguishable') }}</p>
      <UiSwitchRow
        v-for="item in switches"
        :id="`mention-style-${item.key}`"
        :key="item.key"
        :label="item.name"
        :model-value="mentionStyle.effects[item.key]"
        @update:model-value="mentionStyle.effects[item.key] = $event"
      />
    </div>
  </UiPanel>
</template>

<style scoped>
.nl-mention-style__stack { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.nl-mention-style__notice { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }

/* A sample of the editor's own mention look, so it keeps the reading face and the editor's colours. */
.nl-mention-style__sample {
  display: block;
  padding: var(--cat-space-2) var(--cat-space-3);
  border: 1px solid var(--cat-line);
  border-radius: var(--cat-radius);
  background: var(--cat-bg);
  font-family: var(--font-serif);
  font-size: 15px;
  line-height: 1.7;
}
</style>
