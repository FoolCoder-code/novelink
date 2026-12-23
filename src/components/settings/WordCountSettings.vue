<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'
import { countText } from '@/write/wordCount'

const settings = useSettingsStore()
const label = useLabel()

const EXAMPLE = '他說 Hello world，走了。'
const { withPunct, withoutPunct, marks } = countText(EXAMPLE)
</script>

<template>
  <SettingsCard
    heading-id="settings-word-count"
    :title="label('字數', 'Word count')"
    :info="label('依文字本身計算：中日韓文字逐字算，其他文字逐單字算，和介面語言無關', 'Follows the text itself, not the interface language: Chinese, Japanese and Korean by character, other scripts by word')"
  >
    <div class="nl-switch">
      <label for="count-letters">{{ label('「含標點」的英文逐字母計算', 'With punctuation: count English by letter') }}</label>
      <InfoTip
        :text="label('只影響「含標點」的數字。關閉時，一個英文單字算 1', 'Only changes the figure with punctuation. Off: an English word counts as 1')"
      />
      <button
        id="count-letters"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.countLetters"
        @click="settings.setCountLetters(!settings.countLetters)"
      />
    </div>
    <p class="nl-word-count__example">
      {{ label('例如', 'Example') }}「{{ EXAMPLE }}」{{ label(`${withoutPunct} 字，含標點`, `${withoutPunct} words, with punctuation`) }}
      <strong>{{ settings.countLetters ? withPunct : withoutPunct + marks }}</strong>
    </p>
  </SettingsCard>
</template>

<style scoped>
.nl-word-count__example {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-word-count__example strong {
  color: var(--ink);
}
</style>
