<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getManuscriptTree, replaceMentions, setManuscriptBody, type MentionInput } from '@/api/manuscript'
import MentionTextarea from '@/components/MentionTextarea.vue'
import { useMentionResolution } from '@/components/useMentionResolution'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import {
  countableText,
  refKey,
  storedParts,
  type Placeholders,
  type ResolvedMap,
} from '@/mention/anchors'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { debounce } from '@/utils/debounce'
import { decodeBody, encodeBody } from '@/utils/manuscriptText'
import { countText, type TextCounts } from '@/write/wordCount'

const AUTOSAVE_MS = 800
/** Unresolved and removed mentions count as no text, so a placeholder never adds words. */
const COUNT_PLACEHOLDERS: Placeholders = { pending: '', entryMissing: '', aliasMissing: '' }

const props = defineProps<{ sceneId: string; title: string; mode?: 'edit' | 'focus' | 'preview' }>()
const emit = defineEmits<{ saved: []; count: [counts: TextCounts] }>()

const label = useLabel()
const toast = useToastStore()
const snapshots = useSnapshotSettingsStore()
const loadedId = ref<string | null>(null)
/** Stored text: the body with mention tokens. The field shows its literal or rendered form. */
const stored = ref('')
const savedStored = ref('')
/**
 * Bumped when the field must show new text. The field is keyed by it, so a field still editing an old
 * text is replaced, and its late edits are dropped by the revision they were sent with.
 */
const revision = ref(0)
const onFieldUpdate = computed(() => {
  const current = revision.value
  return (value: string) => onUpdate(value, current)
})
let queue: Promise<void> = Promise.resolve()

const resolved = useMentionResolution(stored)
/** Last known resolution per token, so a token keeps its display text while a new resolution is pending. */
const known = ref<ResolvedMap>({})
watch(resolved, (map) => {
  known.value = { ...known.value, ...map }
})

function countable(text: string): string {
  return countableText(text, known.value, COUNT_PLACEHOLDERS)
}

const live = computed<TextCounts>(() => countText(countable(stored.value)))
watch(live, (counts) => emit('count', counts))

const { markDirty, markClean } = useUnsavedGuard('manuscript-scene-editor', { save, discard })

function discard() {
  stored.value = savedStored.value
  markClean()
  revision.value++
}

/** Writes come one at a time. A failed write rejects its caller and leaves the editor dirty. */
function save(): Promise<void> {
  const next = queue.catch(() => undefined).then(persist)
  queue = next
  return next
}

/** Code points in a string, the unit Rust's `chars()` counts. */
function codePoints(text: string): number {
  return Array.from(text).length
}

/**
 * One row per mention token. The position is the code-point offset of the token start in the stored
 * text, the same string the body keeps.
 */
function mentionRows(text: string): MentionInput[] {
  const rows: MentionInput[] = []
  let offset = 0
  for (const part of storedParts(text)) {
    if ('ref' in part) {
      rows.push({ entryId: part.ref.entryId, aliasId: part.ref.aliasValueId ?? null, position: offset })
      offset += codePoints(refKey(part.ref)) + 2
    } else {
      offset += codePoints(part.text)
    }
  }
  return rows
}

async function persist() {
  const id = loadedId.value
  const text = stored.value
  if (id === null || text === savedStored.value) {
    markClean()
    return
  }
  const counts = live.value
  try {
    await setManuscriptBody(id, encodeBody(text), counts.withoutPunct, counts.withPunct, snapshots.settings)
    await replaceMentions(id, mentionRows(text))
  } catch (error) {
    toast.pushError(error)
    throw error
  }
  savedStored.value = text
  if (stored.value === text) markClean()
  emit('saved')
}

const autosave = debounce(() => {
  save().catch(() => undefined)
}, AUTOSAVE_MS)

function onUpdate(value: string, fromRevision: number) {
  if (fromRevision !== revision.value) return
  stored.value = value
  if (value === savedStored.value) markClean()
  else markDirty()
  autosave.call()
}

/** Writes any pending edit now and waits for every queued write. */
async function settle() {
  autosave.flush()
  await queue.catch(() => undefined)
}

async function load(id: string) {
  loadedId.value = null
  stored.value = ''
  savedStored.value = ''
  revision.value++
  try {
    const tree = await getManuscriptTree()
    const node = tree.find((candidate) => candidate.id === id)
    const body = decodeBody(node?.bodyJson ?? null)
    if (body === null) {
      // The body stays untouched and the field stays locked, so an unknown format is never overwritten.
      toast.push(label('無法讀取此場景的內容，編輯區已鎖定。', 'Could not read this scene. The editor is locked.'))
      markClean()
      return
    }
    stored.value = body
    savedStored.value = body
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

defineExpose({ settle })
</script>

<template>
  <article class="nl-scene">
    <h1 class="nl-scene__title">{{ title }}</h1>
    <div class="nl-scene__page" @focusout="autosave.flush()">
      <MentionTextarea
        variant="prose"
        input-id="scene-text"
        :key="revision"
        :model-value="stored"
        :aria-label="label('場景內容', 'Scene text')"
        :disabled="loadedId === null"
        :focus-paragraph="props.mode === 'focus'"
        @update:model-value="onFieldUpdate"
      />
    </div>
  </article>
</template>

<style scoped>
.nl-scene {
  box-sizing: border-box;
  width: 100%;
  max-width: 640px;
  min-height: 100%;
  margin: 0 auto;
  font-family: var(--font-serif);
  color: var(--ink);
}

.nl-scene__title {
  margin: 0 0 24px;
  font-size: 28px;
  line-height: 38px;
  font-weight: 600;
}

.nl-scene__page {
  min-height: 100%;
}
</style>
