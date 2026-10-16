<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { GroupRecord } from '@/api/registry'

const props = defineProps<{
  open: boolean
  groups: GroupRecord[]
}>()

const emit = defineEmits<{
  close: []
  created: [kind: 'project' | 'group']
}>()

type Kind = 'project' | 'group'

const KINDS: { value: Kind; label: string }[] = [
  { value: 'project', label: '專案 Project' },
  { value: 'group', label: '群組 Group' },
]

const TITLE_ID = 'np-title'
const FOCUSABLE = 'button, input, select, [tabindex]'

const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const kind = ref<Kind>('project')
const name = ref('')
const isGroup = computed(() => kind.value === 'group')
const title = computed(() => (isGroup.value ? '新增群組 New group' : '新增專案 New project'))

let returnFocus: HTMLElement | null = null

function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  kind.value = 'project'
  name.value = ''
  nameInput.value?.focus()
}

function restoreFocus() {
  returnFocus?.focus()
  returnFocus = null
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) activate()
    else restoreFocus()
  },
  { flush: 'post' },
)

onMounted(() => {
  if (props.open) activate()
})

onUnmounted(restoreFocus)

function trapTab(e: KeyboardEvent) {
  const root = dialogEl.value
  if (!root) return
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0,
  )
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const active = document.activeElement
  const outside = !root.contains(active)
  if (e.shiftKey && (active === first || outside)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || outside)) {
    e.preventDefault()
    first.focus()
  }
}

function onRadioKey(e: KeyboardEvent, values: string[], current: string, pick: (v: string) => void) {
  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0
  if (!step) return
  e.preventDefault()
  pick(values[(values.indexOf(current) + step + values.length) % values.length])
  nextTick(() => {
    const group = (e.currentTarget as HTMLElement).closest('[role="radiogroup"]')
    group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  })
}

function onKindKey(e: KeyboardEvent) {
  onRadioKey(e, KINDS.map((k) => k.value), kind.value, (v) => (kind.value = v as Kind))
}
</script>

<template>
  <div v-if="open" class="nl-newproj-scrim" @click.self="emit('close')">
    <section
      ref="dialogEl"
      class="nl-newproj"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      @keydown.esc.stop="emit('close')"
      @keydown.tab="trapTab"
    >
      <h2 :id="TITLE_ID" class="nl-newproj__title">{{ title }}</h2>

      <div role="radiogroup" aria-label="類型 Kind" class="nl-seg nl-newproj__kind">
        <button
          v-for="k in KINDS"
          :key="k.value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="kind === k.value ? 'true' : 'false'"
          :tabindex="kind === k.value ? 0 : -1"
          @click="kind = k.value"
          @keydown="onKindKey"
        >
          {{ k.label }}
        </button>
      </div>

      <div class="nl-field">
        <label class="nl-label" for="np-name">{{ isGroup ? '群組名稱 Name' : '專案名稱 Name' }}</label>
        <input id="np-name" ref="nameInput" v-model="name" class="nl-input" type="text" autocomplete="off" />
      </div>

      <footer class="nl-newproj__actions">
        <button type="button" class="nl-btn nl-btn--secondary" @click="emit('close')">取消 Cancel</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.nl-newproj-scrim {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 110px;
  background: var(--scrim);
}

.nl-newproj {
  width: 540px;
  max-width: calc(100vw - 32px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  background: var(--surface-2);
  color: var(--ink);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-popover);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 22px;
}

.nl-newproj :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-newproj__title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
}

.nl-newproj__kind {
  align-self: flex-start;
}

.nl-newproj .nl-field {
  width: 100%;
}

.nl-newproj__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
