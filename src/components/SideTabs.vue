<script setup lang="ts" generic="T extends string">
import { nextTick, ref } from 'vue'

/**
 * A side panel's tab bar. Arrow keys, Home and End move between the tabs that can be used and open them. A tab
 * that cannot be used here stays visible, dimmed and inert, and says why.
 */
const props = defineProps<{
  tabs: { id: T; label: string; disabledReason?: string }[]
  modelValue: T
  /** The tab list's accessible name. */
  label: string
  /** Prefix of the tab ids; each tab is `${idPrefix}-${id}`. */
  idPrefix: string
  /** Id of the panel the tabs control. */
  panelId: string
}>()
const emit = defineEmits<{ 'update:modelValue': [tab: T] }>()

const list = ref<HTMLElement | null>(null)

function onKeydown(event: KeyboardEvent, index: number) {
  const usable = props.tabs.map((tab, i) => (tab.disabledReason ? -1 : i)).filter((i) => i >= 0)
  const here = usable.indexOf(index)
  const next = { ArrowRight: here + 1, ArrowLeft: here - 1, Home: 0, End: usable.length - 1 }[event.key]
  if (next === undefined || usable.length === 0) return
  event.preventDefault()
  const at = usable[(next + usable.length) % usable.length]!
  emit('update:modelValue', props.tabs[at]!.id)
  void nextTick(() => list.value?.querySelectorAll<HTMLElement>('[role="tab"]')[at]?.focus())
}
</script>

<template>
  <div ref="list" class="side-tabs" role="tablist" :aria-label="label">
    <button
      v-for="(tab, index) in tabs"
      :id="`${idPrefix}-${tab.id}`"
      :key="tab.id"
      type="button"
      role="tab"
      class="side-tabs__tab"
      :class="{ 'nl-locked': tab.disabledReason }"
      :aria-selected="modelValue === tab.id"
      :aria-controls="panelId"
      :aria-disabled="tab.disabledReason ? 'true' : undefined"
      :title="tab.disabledReason"
      :tabindex="modelValue === tab.id ? 0 : -1"
      @click="!tab.disabledReason && emit('update:modelValue', tab.id)"
      @keydown="onKeydown($event, index)"
    >
      {{ tab.label }}
      <slot name="badge" :tab="tab.id" />
    </button>
  </div>
</template>

<style scoped>
/* Wraps to two rows when both languages are shown. */
.side-tabs { display: flex; flex: none; flex-wrap: wrap; border-bottom: 1px solid var(--border); }
.side-tabs__tab {
  flex: 1 0 auto;
  height: 32px;
  margin-bottom: -1px;
  padding: 0 6px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-muted);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.side-tabs__tab:hover { color: var(--ink); }
.side-tabs__tab[aria-selected='true'] { border-bottom-color: var(--accent); color: var(--ink); font-weight: 600; }
.side-tabs__tab:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: var(--radius-sm); }
/* A tab that cannot be used here: dimmed like other locked controls, and hover does not light it. */
.side-tabs__tab[aria-disabled='true'], .side-tabs__tab[aria-disabled='true']:hover { color: var(--ink-disabled); cursor: default; }
</style>
