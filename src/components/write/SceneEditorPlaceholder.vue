<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getManuscriptTree, setManuscriptBody } from '@/api/manuscript'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { debounce } from '@/utils/debounce'
import { decodeBody, encodeBody } from '@/utils/manuscriptText'
import { countText } from '@/write/wordCount'

// Placeholder editor: a later task replaces it and keeps the sceneId prop and saved event.
const AUTOSAVE_MS = 800

const props = defineProps<{ sceneId: string }>()
const emit = defineEmits<{ saved: [] }>()

const label = useLabel()
const toast = useToastStore()
const loadedId = ref<string | null>(null)
const text = ref('')
const savedText = ref('')
let queue: Promise<void> = Promise.resolve()

const { markDirty, markClean } = useUnsavedGuard('manuscript-scene-editor', { save, discard })

function discard() {
  text.value = savedText.value
}

/** Writes come one at a time. A failed write rejects its caller and leaves the editor dirty. */
function save(): Promise<void> {
  const next = queue.catch(() => undefined).then(persist)
  queue = next
  return next
}

async function persist() {
  const id = loadedId.value
  const body = text.value
  if (id === null || body === savedText.value) {
    markClean()
    return
  }
  try {
    const counts = countText(body)
    await setManuscriptBody(id, encodeBody(body), counts.withoutPunct, counts.withPunct)
  } catch (error) {
    toast.pushError(error)
    throw error
  }
  savedText.value = body
  if (text.value === body) markClean()
  emit('saved')
}

const autosave = debounce(() => {
  save().catch(() => undefined)
}, AUTOSAVE_MS)

function onInput(event: Event) {
  text.value = (event.target as HTMLTextAreaElement).value
  markDirty()
  autosave.call()
}

/** Writes any pending edit now and waits for every queued write. */
async function settle() {
  autosave.flush()
  await queue.catch(() => undefined)
}

async function load(id: string) {
  loadedId.value = null
  try {
    const tree = await getManuscriptTree()
    const node = tree.find((candidate) => candidate.id === id)
    const body = decodeBody(node?.bodyJson ?? null)
    text.value = body
    savedText.value = body
    loadedId.value = id
    markClean()
  } catch (error) {
    toast.pushError(error)
  }
}

watch(
  () => props.sceneId,
  async (id) => {
    await settle()
    await load(id)
  },
)

onMounted(() => load(props.sceneId))

onBeforeUnmount(() => {
  autosave.flush()
})
</script>

<template>
  <textarea
    class="nl-scene-editor"
    :value="text"
    :disabled="loadedId === null"
    :aria-label="label('場景內容', 'Scene text')"
    @input="onInput"
    @blur="autosave.flush()"
  />
</template>

<style scoped>
.nl-scene-editor {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 100%;
  max-width: 520px;
  margin: 0 auto;
  padding: 0;
  border: 0;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 17px;
  line-height: 30px;
}

.nl-scene-editor:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-scene-editor:disabled {
  color: var(--ink-disabled);
}
</style>
