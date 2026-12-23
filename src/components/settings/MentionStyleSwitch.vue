<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import '@/components/mentionStyle.css'
import { type MentionEffects, useMentionStyleStore } from '@/stores/mentionStyle'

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
  <SettingsCard
    heading-id="settings-mention-style"
    :title="label('提及樣式', 'Mention style')"
    :info="label('紅色虛線是找不到對象的提及，不受這些開關影響。', 'Red dashed marks a mention with no target. These switches do not change it.')"
  >
    <span class="nl-mention-style__sample" v-bind="previewAttrs">
      <span class="mt-token">林默</span>把外套拉到下巴，<span class="mt-token">默</span>沒有回頭，<span class="mt-token is-missing">沈舟</span>還在碼頭等他。
    </span>
    <p v-if="allOff" class="nl-mention-style__notice">{{ label('提及將無法區分', 'Mentions become indistinguishable') }}</p>
    <div v-for="item in switches" :key="item.key" class="nl-switch">
      <span>{{ item.name }}</span>
      <button
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-label="item.name"
        :aria-checked="mentionStyle.effects[item.key] ? 'true' : 'false'"
        @click="mentionStyle.effects[item.key] = !mentionStyle.effects[item.key]"
      />
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-mention-style__notice {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-mention-style__sample {
  display: block;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 15px;
  line-height: 1.7;
}
</style>
