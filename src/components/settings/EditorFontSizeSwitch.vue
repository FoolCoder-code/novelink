<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { EDITOR_FONT_SIZES, type EditorFontSizeKey, useEditorFontSizeStore } from '@/stores/editorFontSize'

const editorFont = useEditorFontSizeStore()
const group = ref<HTMLElement>()
const label = useLabel()

const options = computed<{ value: EditorFontSizeKey; name: string; size: number }[]>(() =>
  [
    { value: 'small', name: label('小', 'Small') },
    { value: 'medium', name: label('中', 'Medium') },
    { value: 'large', name: label('大', 'Large') },
    { value: 'extraLarge', name: label('特大', 'Extra large') },
  ].map((option) => ({ ...option, size: EDITOR_FONT_SIZES.find((step) => step.key === option.value)!.size })),
)

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + options.value.length) % options.value.length
  editorFont.choice = options.value[next]!.value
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
  <section class="nl-editor-font" aria-labelledby="settings-editor-font-size">
    <h2 id="settings-editor-font-size" class="nl-editor-font__title">{{ label('編輯器字體大小', 'Editor font size') }}</h2>
    <p id="settings-editor-font-note" class="nl-editor-font__note">
      {{ label('寫作頁與專注模式的散文，專注模式另加 2px', 'Prose on the write page and in focus mode; focus adds 2px') }}
    </p>
    <div
      ref="group"
      class="nl-editor-font__options"
      role="radiogroup"
      aria-labelledby="settings-editor-font-size"
      aria-describedby="settings-editor-font-note"
    >
      <button
        v-for="(option, index) in options"
        :key="option.value"
        type="button"
        role="radio"
        class="nl-editor-font__option"
        :aria-labelledby="`editor-font-size-${option.value}`"
        :aria-checked="editorFont.choice === option.value"
        :tabindex="editorFont.choice === option.value ? 0 : -1"
        @click="editorFont.choice = option.value"
        @keydown="onKeydown($event, index)"
      >
        <span class="nl-editor-font__head">
          <span :id="`editor-font-size-${option.value}`" class="nl-editor-font__name">{{ option.name }}</span>
          <span class="nl-editor-font__px">{{ option.size }}px</span>
        </span>
        <span class="nl-editor-font__sample" :style="{ fontSize: `${option.size}px` }">
          {{ label('林默把外套拉到下巴，沒有回頭。', 'Lin Mo pulled his coat up to his chin.') }}
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.nl-editor-font {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 32px;
}

.nl-editor-font__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-editor-font__note {
  margin: 0;
  font-size: 13px;
  color: var(--ink-muted);
}

.nl-editor-font__options {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.nl-editor-font__option {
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

.nl-editor-font__option[aria-checked='true'] {
  border-color: var(--accent-text);
}

.nl-editor-font__option:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-editor-font__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.nl-editor-font__name {
  font-size: 13px;
  font-weight: 600;
}

.nl-editor-font__px {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

.nl-editor-font__sample {
  display: block;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  color: var(--ink);
  font-family: var(--font-serif);
  line-height: 1.7;
}

@media (prefers-reduced-motion: reduce) {
  .nl-editor-font__option {
    transition: none;
  }
}
</style>
