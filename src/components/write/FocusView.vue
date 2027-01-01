<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SceneEditor from './SceneEditor.vue'
import { useFocusStatusShown } from '@/composables/useFocusStatus'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'
import { formatCount } from '@/utils/manuscriptText'
import type { TextCounts } from '@/write/wordCount'

const props = defineProps<{ sceneId: string; title: string; closing?: boolean }>()
const emit = defineEmits<{ loaded: [] }>()

const label = useLabel()
const settings = useSettingsStore()
const statusShown = useFocusStatusShown()
const route = useRoute()
const router = useRouter()
const editor = ref<InstanceType<typeof SceneEditor> | null>(null)
const root = ref<HTMLElement | null>(null)
const counts = ref<TextCounts | null>(null)
const returnFocus = document.activeElement

const wordsText = computed(() => {
  if (!counts.value) return ''
  const words = formatCount(counts.value.withoutPunct)
  return label(`${words} 字`, `${words} words`)
})

/** The mention picker and alias menu take Esc first. Their keydown is `preventDefault`ed, or comes from `.mt-menu`. */
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || props.closing) return
  if ((event.target as HTMLElement | null)?.closest?.('.mt-menu')) return
  const query = { ...route.query }
  delete query.mode
  void router.replace({ path: route.path, query })
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  root.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
})

defineExpose({ root, settle: () => editor.value?.settle() ?? Promise.resolve() })
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="nl-focus"
      :class="{ 'nl-focus--status': statusShown }"
      role="region"
      tabindex="-1"
      :aria-label="label('專注模式', 'Focus mode')"
      :inert="closing"
    >
      <header class="nl-focus__bar">
        <span class="nl-focus__title">{{ title }}</span>
        <span class="nl-focus__hint">{{ label('Esc 離開專注', 'Esc to exit focus') }}</span>
      </header>
      <div class="nl-focus__stage" :style="{ maxWidth: `${settings.editorWidth + 48}px` }">
        <SceneEditor ref="editor" mode="focus" :scene-id="sceneId" :title="title" @loaded="emit('loaded')" @count="counts = $event" />
      </div>
      <p v-if="wordsText" class="nl-focus__count">{{ wordsText }}</p>
    </div>
  </Teleport>
</template>

<style scoped>
.nl-focus {
  position: fixed;
  inset: 0;
  z-index: var(--layer-focus);
  display: flex;
  flex-direction: column;
  background: var(--surface-1);
  color: var(--ink);
  overflow: auto;
  /* The bar is pinned over the top: the caret scrolls clear of it. */
  --focus-bar-height: 40px;
  scroll-padding-top: var(--focus-bar-height);
}

/* While the status bar shows over the foot, the caret scrolls clear of it and popups placed by edges() stop above it. */
.nl-focus.nl-focus--status {
  scroll-padding-bottom: var(--statusbar-height);
}

.nl-focus:focus {
  outline: none;
}

.nl-focus__bar {
  position: sticky;
  top: 0;
  /* Above the editor's textarea (1), below its mention picker (10). */
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 16px;
  flex: none;
  box-sizing: border-box;
  height: var(--focus-bar-height);
  padding: 0 16px;
  background: var(--surface-1);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}

.nl-focus__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nl-focus__hint {
  margin-left: auto;
  white-space: nowrap;
}

.nl-focus__stage {
  box-sizing: border-box;
  width: 100%;
  margin: 0 auto;
  padding: 160px 24px 120px;
}

/* The scene title is announced by the bar, so the heading is kept for assistive tech only. */
.nl-focus :deep(.nl-scene__title) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.nl-focus :deep(.nl-scene) {
  max-width: none;
}

.nl-focus :deep(.mt-field.is-prose .nl-input.nl-textarea),
.nl-focus :deep(.mt-field.is-prose .mt-mirror) {
  font-family: var(--font-serif);
  font-size: var(--editor-focus-font-size, 19px);
  line-height: var(--editor-focus-line-height, 34px);
}

.nl-focus__count {
  position: fixed;
  bottom: 20px;
  left: 50%;
  translate: -50% 0;
  margin: 0;
  padding: 0 16px;
  height: 32px;
  display: flex;
  align-items: center;
  border-radius: var(--radius-full);
  background: var(--surface-2);
  box-shadow: var(--shadow-popover);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}

/* Clears the status bar while it shows above focus mode. */
.nl-focus--status .nl-focus__count {
  bottom: calc(var(--statusbar-height) + 20px);
}

.nl-focus :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
