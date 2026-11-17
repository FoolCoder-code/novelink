<script setup lang="ts">
import { ref } from 'vue'

export interface TabItem {
  id: string
  label: string
  /** The id of the panel this tab shows, so assistive tech can link them. */
  panel?: string
  /** The element id of the tab itself, so its panel can name it. */
  domId?: string
  disabled?: boolean
}

const props = withDefaults(defineProps<{ tabs: TabItem[]; modelValue: string; label: string; orientation?: 'horizontal' | 'vertical' }>(), {
  orientation: 'horizontal',
})
const emit = defineEmits<{ 'update:modelValue': [id: string] }>()

const buttons = ref<HTMLButtonElement[]>([])

/** Moves to another enabled tab. The arrow keys wrap around; Home and End jump to the ends. */
function onKeydown(event: KeyboardEvent, from: number) {
  // A vertical list answers to the up and down arrows too, and still to left and right, as the old settings list did.
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End', ...(props.orientation === 'vertical' ? ['ArrowUp', 'ArrowDown'] : [])]
  if (!keys.includes(event.key)) return
  event.preventDefault()
  const enabled = props.tabs.map((tab, index) => ({ tab, index })).filter((entry) => !entry.tab.disabled)
  const position = enabled.findIndex((entry) => entry.index === from)
  if (enabled.length === 0) return
  const target =
    event.key === 'Home' ? enabled[0]
    : event.key === 'End' ? enabled[enabled.length - 1]
    : enabled[(position + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + enabled.length) % enabled.length]
  emit('update:modelValue', target.tab.id)
  buttons.value[target.index]?.focus()
}
</script>

<template>
  <div class="ui-tabs" role="tablist" :aria-label="label" :aria-orientation="orientation === 'vertical' ? 'vertical' : undefined" :data-orientation="orientation" data-ui="tabs" data-ui-flow>
    <button
      v-for="(tab, index) in tabs"
      :id="tab.domId"
      :key="tab.id"
      :ref="(el) => { if (el) buttons[index] = el as HTMLButtonElement }"
      class="ui-tab"
      role="tab"
      type="button"
      :aria-selected="tab.id === modelValue"
      :aria-controls="tab.panel"
      :tabindex="tab.id === modelValue ? 0 : -1"
      :disabled="tab.disabled"
      data-ui="tab"
      @click="emit('update:modelValue', tab.id)"
      @keydown="onKeydown($event, index)"
    >
      {{ tab.label }}
    </button>
  </div>
</template>

<style scoped>
.ui-tabs {
  display: inline-flex;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
}

.ui-tabs[data-orientation='vertical'] { display: flex; flex-direction: column; }
.ui-tabs[data-orientation='vertical'] .ui-tab { text-align: start; }
.ui-tabs[data-orientation='vertical'] .ui-tab + .ui-tab { border-top: 1px solid var(--cat-line-soft); }

.ui-tab {
  box-sizing: border-box;
  min-height: calc(var(--cat-control-h) - 2px);
  padding: 0 var(--cat-space-4);
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 500 var(--cat-text-md) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}

.ui-tab:hover,
.ui-tab.is-hover {
  background: var(--cat-line-soft);
}

/* Selected is more than a fill: a bar under the label, so it does not depend on colour alone. */
.ui-tab[aria-selected='true'] {
  background: var(--cat-sel);
  color: var(--cat-sel-ink);
  font-weight: 700;
  box-shadow: inset 0 -2px 0 var(--cat-sel-ink);
}

.ui-tab:focus-visible,
.ui-tab.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: -4px;
}

.ui-tab:disabled {
  background: transparent;
  color: var(--cat-sub);
  box-shadow: none;
  cursor: not-allowed;
}
</style>
