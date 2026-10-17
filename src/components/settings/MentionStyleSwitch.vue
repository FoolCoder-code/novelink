<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import '@/components/mentionStyle.css'
import { type MentionStyle, useMentionStyleStore } from '@/stores/mentionStyle'

const mentionStyle = useMentionStyleStore()
const group = ref<HTMLElement>()
const label = useLabel()

const options = computed<{ value: MentionStyle; name: string }[]>(() => [
  { value: 'underline', name: label('僅底線', 'Underline') },
  { value: 'tint', name: label('底色', 'Tint') },
  { value: 'accent', name: label('強調色', 'Accent') },
])

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + options.value.length) % options.value.length
  mentionStyle.choice = options.value[next]!.value
  await nextTick()
  group.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

function onKeydown(e: KeyboardEvent, index: number) {
  const step = keys[e.key]
  if (step === undefined) return
  e.preventDefault()
  void move(index, step)
}
</script>

<template>
  <section class="nl-mention-style" aria-labelledby="settings-mention-style">
    <h2 id="settings-mention-style" class="nl-mention-style__title">{{ label('提及樣式', 'Mention style') }}</h2>
    <div ref="group" class="nl-mention-style__options" role="radiogroup" aria-labelledby="settings-mention-style">
      <button
        v-for="(option, index) in options"
        :key="option.value"
        type="button"
        role="radio"
        class="nl-mention-style__option"
        :aria-labelledby="`mention-style-${option.value}`"
        :aria-checked="mentionStyle.choice === option.value"
        :tabindex="mentionStyle.choice === option.value ? 0 : -1"
        @click="mentionStyle.choice = option.value"
        @keydown="onKeydown($event, index)"
      >
        <span :id="`mention-style-${option.value}`" class="nl-mention-style__name">{{ option.name }}</span>
        <span class="nl-mention-style__sample" :data-mention-style="option.value">
          <span class="mt-token">林默</span>把外套拉到下巴，<span class="mt-token">默</span>沒有回頭，<span class="mt-token is-missing">沈舟</span>還在碼頭等他。
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.nl-mention-style {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 32px;
}

.nl-mention-style__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-mention-style__options {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.nl-mention-style__option {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 240px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--ink);
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease;
}

.nl-mention-style__option[aria-checked='true'] {
  border-color: var(--accent-text);
}

.nl-mention-style__option:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-mention-style__name {
  font-size: 13px;
  font-weight: 600;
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

@media (prefers-reduced-motion: reduce) {
  .nl-mention-style__option {
    transition: none;
  }
}
</style>
