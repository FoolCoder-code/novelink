<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import type { Choice, SelectOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const isOpen = ref(false)
const active = ref(0)

const choices = computed<Choice[]>(() => (props.options as SelectOptions).choices ?? [])

const selectedIds = computed(() => {
  const raw = Array.isArray(props.modelValue) ? (props.modelValue as unknown[]) : []
  return [...new Set(raw.filter((item): item is string => typeof item === 'string'))]
})

const pills = computed(() =>
  selectedIds.value.map((id) => ({ id, label: choices.value.find((choice) => choice.id === id)?.label })),
)

const available = computed(() => choices.value.filter((choice) => !selectedIds.value.includes(choice.id)))

const canOpen = computed(() => !props.disabled && available.value.length > 0)
const activeIndex = computed(() => Math.min(active.value, Math.max(available.value.length - 1, 0)))
const listboxId = computed(() => `${props.inputId}-listbox`)

function optionId(index: number): string {
  return `${props.inputId}-option-${index}`
}

function pillName(label: string | undefined): string {
  return label ?? bilingual('（已刪除）', '(Deleted)')
}

function remove(id: string) {
  if (props.disabled) return
  emit('update:modelValue', selectedIds.value.filter((item) => item !== id))
}

function select(id: string) {
  if (props.disabled) return
  emit('update:modelValue', [...selectedIds.value, id])
  close(true)
}

function onPointerDown(event: Event) {
  if (!rootRef.value?.contains(event.target as Node)) close(false)
}

function open() {
  if (!canOpen.value || isOpen.value) return
  isOpen.value = true
  active.value = 0
  document.addEventListener('pointerdown', onPointerDown)
  void nextTick(() => listRef.value?.focus())
}

function toggle() {
  if (isOpen.value) close(true)
  else open()
}

function close(restoreFocus: boolean) {
  if (!isOpen.value) return
  isOpen.value = false
  document.removeEventListener('pointerdown', onPointerDown)
  if (restoreFocus) void nextTick(() => triggerRef.value?.focus())
}

function onListKeydown(event: KeyboardEvent) {
  const count = available.value.length
  if (event.key === 'Escape') {
    event.preventDefault()
    close(true)
  } else if (event.key === 'Tab') {
    close(false)
  } else if (count === 0) {
    return
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    active.value = (activeIndex.value + 1) % count
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    active.value = (activeIndex.value - 1 + count) % count
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const choice = available.value[activeIndex.value]
    if (choice) select(choice.id)
  }
}

onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))
</script>

<template>
  <div ref="rootRef" class="nl-multi">
    <div
      class="nl-slot__box"
      :class="{ 'nl-multi--disabled': disabled, 'nl-multi--invalid': invalid }"
    >
      <span
        v-for="pill in pills"
        :key="pill.id"
        class="nl-pill"
        :class="{ 'nl-multi__pill--deleted': pill.label === undefined }"
      >
        <span>{{ pillName(pill.label) }}</span>
        <button
          v-if="!disabled"
          type="button"
          class="nl-pill__x"
          :aria-label="`${bilingual('移除', 'Remove')} ${pillName(pill.label)}`"
          @click="remove(pill.id)"
        >
          <X aria-hidden="true" />
        </button>
      </span>
      <button
        :id="inputId"
        ref="triggerRef"
        :aria-label="ariaLabel ? `${ariaLabel} ${bilingual('新增', 'Add')}` : undefined"
        type="button"
        class="nl-pill__add"
        aria-haspopup="listbox"
        :aria-expanded="isOpen ? 'true' : 'false'"
        :aria-controls="isOpen ? listboxId : undefined"
        :aria-disabled="canOpen ? undefined : 'true'"
        :aria-invalid="invalid ? 'true' : undefined"
        @click="toggle"
        @keydown.down.prevent="open"
      >
        + {{ bilingual('選擇', 'Select') }}
      </button>
      <span v-if="choices.length === 0" class="nl-multi__hint">{{ bilingual('尚無選項', 'No options') }}</span>
    </div>
    <div
      v-if="isOpen"
      :id="listboxId"
      ref="listRef"
      role="listbox"
      tabindex="-1"
      class="nl-multi__list"
      :aria-labelledby="inputId"
      :aria-label="ariaLabel"
      :aria-activedescendant="available.length ? optionId(activeIndex) : undefined"
      @keydown="onListKeydown"
    >
      <div
        v-for="(choice, index) in available"
        :id="optionId(index)"
        :key="choice.id"
        role="option"
        class="nl-multi__option"
        :aria-selected="index === activeIndex ? 'true' : 'false'"
        @click="select(choice.id)"
        @mousemove="active = index"
      >
        {{ choice.label }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-multi {
  position: relative;
  min-width: 0;
  max-width: 100%;
}
.nl-multi .nl-pill {
  max-width: 100%;
  height: auto;
  min-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.nl-multi--disabled {
  background: var(--surface-0);
  box-shadow: none;
}
.nl-multi--invalid {
  border-color: var(--danger);
}
.nl-multi__pill--deleted {
  border-style: dashed;
  color: var(--ink-muted);
}
.nl-multi__hint {
  color: var(--ink-muted);
  font-size: 12px;
}
.nl-pill__add[aria-disabled='true'] {
  color: var(--ink-disabled);
  cursor: not-allowed;
}
.nl-pill__add:focus-visible,
.nl-pill__x:focus-visible,
.nl-multi__list:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nl-multi__list {
  position: absolute;
  z-index: 10;
  top: calc(100% + 4px);
  left: 0;
  min-width: 200px;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: var(--shadow-popover);
  animation: nl-multi-in var(--dur-fast) var(--ease-out);
}
.nl-multi__option {
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.nl-multi__option[aria-selected='true'] {
  background: var(--surface-0);
}
@keyframes nl-multi-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .nl-multi__list {
    animation: none;
  }
}
</style>
