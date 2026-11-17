<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SceneEditor from './SceneEditor.vue'
import { useLabel } from '@/i18n/label'
import { formatCount } from '@/utils/manuscriptText'
import type { TextCounts } from '@/write/wordCount'

const props = defineProps<{ sceneId: string; title: string; closing?: boolean }>()

const label = useLabel()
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
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus()
})

defineExpose({ settle: () => editor.value?.settle() ?? Promise.resolve() })
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="nl-focus"
      role="region"
      tabindex="-1"
      :aria-label="label('專注模式', 'Focus mode')"
      :inert="closing"
    >
      <header class="nl-focus__bar">
        <span class="nl-focus__title">{{ title }}</span>
        <span class="nl-focus__hint">{{ label('Esc 離開專注', 'Esc to exit focus') }}</span>
      </header>
      <div class="nl-focus__stage">
        <SceneEditor ref="editor" mode="focus" :scene-id="sceneId" :title="title" @count="counts = $event" />
      </div>
      <p v-if="wordsText" class="nl-focus__count">{{ wordsText }}</p>
    </div>
  </Teleport>
</template>

<style scoped>
.nl-focus { position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column; background: var(--cat-bg); color: var(--cat-ink); overflow: auto; }
.nl-focus:focus { outline: none; }
.nl-focus__bar { display: flex; align-items: center; gap: var(--cat-space-4); flex: none; padding: var(--cat-space-3) var(--cat-space-4); font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-mono); color: var(--cat-sub); }
.nl-focus__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nl-focus__hint { margin-left: auto; white-space: nowrap; }
.nl-focus__stage { box-sizing: border-box; width: 100%; max-width: 680px; margin: 0 auto; padding: 160px var(--cat-space-5) 120px; }
/* The scene title is announced by the bar, so the heading is kept for assistive tech only. */
.nl-focus :deep(.nl-scene__title) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.nl-focus :deep(.nl-scene) { max-width: none; }
.nl-focus :deep(.mt-field.is-prose .mt-area),
.nl-focus :deep(.mt-field.is-prose .mt-mirror) { font-family: var(--cat-font-serif); font-size: var(--editor-focus-font-size, 19px); line-height: var(--editor-focus-line-height, 34px); }
.nl-focus__count { position: fixed; bottom: var(--cat-space-5); left: 50%; translate: -50% 0; margin: 0; padding: 0 var(--cat-space-4); min-height: var(--cat-control-h); display: flex; align-items: center; border: 1px solid var(--cat-ink); border-radius: var(--cat-radius); background: var(--cat-panel); font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-mono); color: var(--cat-sub); }
.nl-focus :focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
</style>
