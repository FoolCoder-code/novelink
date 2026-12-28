<script lang="ts">
/** Text that is not stored yet, on its way from the page's editor to the one of focus mode or back. */
let handover: { sceneId: string; text: string } | null = null
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { setSpellChecking } from '@/api/editor'
import { getManuscriptTree, replaceMentions, setManuscriptBody, type MentionInput } from '@/api/manuscript'
import PageResizer from './PageResizer.vue'
import MentionTextarea from '@/components/MentionTextarea.vue'
import { useMentionResolution } from '@/components/useMentionResolution'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import {
  COUNT_PLACEHOLDERS,
  countableText,
  mentionRefs,
  refKey,
  storedParts,
  type ResolvedMap,
} from '@/mention/anchors'
import { convertStored, resolveRefs } from '@/mention/convert'
import { useEditorDefaultsStore } from '@/stores/editorDefaults'
import { useProjectMetadataStore } from '@/stores/projectMetadata'
import { useSettingsStore } from '@/stores/settings'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { debounce } from '@/utils/debounce'
import { decodeBody, encodeBody } from '@/utils/manuscriptText'
import { countText, type TextCounts } from '@/write/wordCount'

const PAUSE_MS = 800

const props = defineProps<{ sceneId: string; title: string; mode?: 'edit' | 'focus' | 'preview' }>()
const emit = defineEmits<{ saved: []; loaded: []; count: [counts: TextCounts] }>()

const label = useLabel()
const toast = useToastStore()
const snapshots = useSnapshotSettingsStore()
const settings = useSettingsStore()
const editor = useEditorDefaultsStore()
const metadata = useProjectMetadataStore()
/** `follow` takes the project's writing language from its metadata; none there leaves the field's language unset. */
const spell = computed(() => ({
  check: editor.spellcheck,
  lang: (editor.spellLanguage === 'follow' ? metadata.saved.language : editor.spellLanguage) || undefined,
}))
// On Linux the web view itself must check spelling too, and its setting is shared by every window, so it is
// sent again when this window comes to the front. A failure only leaves it as it was.
const sendSpell = () => void setSpellChecking(spell.value.check, spell.value.lang ?? null).catch(() => {})
watch(spell, sendSpell, { immediate: true })
// Without the writing language the field still works; the language is only a hint.
watch(() => editor.spellLanguage, (choice) => choice === 'follow' && metadata.load().catch(() => {}), { immediate: true })
const loadedId = ref<string | null>(null)
/** Stored text: the body with mention tokens. The field shows its literal or rendered form. */
const stored = ref('')
const savedStored = ref('')
/** `savedStored` as the database has it, with its literals turned into tokens. The field comes to the same text when it is left. */
let savedTokens = ''
const isSaved = (text: string) => text === savedStored.value || text === savedTokens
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
  stored.value = savedTokens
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
 * One row per mention token that names an entry. The position is the code-point offset of the token start in the stored
 * text, the same string the body keeps.
 */
function mentionRows(text: string): MentionInput[] {
  const rows: MentionInput[] = []
  let offset = 0
  for (const part of storedParts(text)) {
    if ('ref' in part) {
      // The name of a relation, or a field's value, is a word like any other: nobody appears in it.
      if (part.ref.relation?.part !== 'kind' && part.ref.slotId === undefined) rows.push({ entryId: part.ref.entryId, aliasId: part.ref.aliasValueId ?? null, position: offset })
      offset += codePoints(refKey(part.ref)) + 2
    } else {
      offset += codePoints(part.text)
    }
  }
  return rows
}

/** The counts of a text whose mentions may be new to the editor. */
async function countsOf(text: string): Promise<TextCounts> {
  const fresh = await resolveRefs(mentionRefs(text).filter((ref) => !known.value[refKey(ref)]))
  known.value = { ...known.value, ...fresh }
  return countText(countable(text))
}

async function persist() {
  const id = loadedId.value
  const typed = stored.value
  if (id === null || isSaved(typed)) {
    markClean()
    return
  }
  // Without the conversion the text is still kept, literals and all.
  const text = await convertStored(typed).catch(() => typed)
  try {
    const counts = text === typed ? live.value : await countsOf(text)
    await setManuscriptBody(id, encodeBody(text), counts.withoutPunct, counts.withPunct, snapshots.settings)
    await replaceMentions(id, mentionRows(text))
  } catch (error) {
    toast.pushError(error)
    throw error
  }
  savedStored.value = typed
  savedTokens = text
  if (isSaved(stored.value)) markClean()
  emit('saved')
}

const saveSoon = debounce(() => {
  save().catch(() => undefined)
}, PAUSE_MS)
let saveLater: ReturnType<typeof setTimeout> | null = null

/** Stores the text when the setting says so. A count of seconds runs from the first change, so typing on does not put it off. */
function autosave() {
  if (settings.autosave === 'off') return
  if (settings.autosave === 'pause') return saveSoon.call()
  saveLater ??= setTimeout(flush, settings.autosave * 1000)
}

/** Stores now what `autosave` would store later. */
function flush() {
  if (saveLater !== null) clearTimeout(saveLater)
  if (saveLater !== null && settings.autosave !== 'off') saveSoon.call()
  saveLater = null
  saveSoon.flush()
}

function onUpdate(value: string, fromRevision: number) {
  if (fromRevision !== revision.value) return
  stored.value = value
  if (isSaved(value)) markClean()
  else markDirty()
  autosave()
}

/**
 * Writes any pending edit now and waits for every queued write. Without autosave the text is not written:
 * it is handed to the next editor of the scene.
 */
async function settle() {
  flush()
  await queue.catch(() => undefined)
  const id = loadedId.value
  if (settings.autosave === 'off' && id !== null && !isSaved(stored.value)) handover = { sceneId: id, text: stored.value }
}

async function load(id: string) {
  loadedId.value = null
  stored.value = ''
  savedStored.value = savedTokens = ''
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
    savedStored.value = savedTokens = body
    loadedId.value = id
    markClean()
    if (handover?.sceneId === id) {
      stored.value = handover.text
      markDirty()
    }
    handover = null
    emit('loaded')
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

onMounted(() => {
  void load(props.sceneId)
  window.addEventListener('focus', sendSpell)
})
onBeforeUnmount(() => window.removeEventListener('focus', sendSpell))

onBeforeUnmount(flush)

defineExpose({ settle, save })
</script>

<template>
  <article
    class="nl-scene"
    :style="{ '--page-width': `${settings.editorWidth}px`, '--page-height': props.mode === 'focus' ? undefined : 'auto' }"
  >
    <h1 class="nl-scene__title">{{ title }}</h1>
    <div class="nl-scene__page" @focusout="flush">
      <MentionTextarea
        variant="prose"
        input-id="scene-text"
        :key="revision"
        :model-value="stored"
        :aria-label="label('場景內容', 'Scene text')"
        :disabled="loadedId === null"
        :focus-paragraph="props.mode === 'focus'"
        :spell="spell"
        @update:model-value="onFieldUpdate"
      />
      <PageResizer v-if="props.mode !== 'focus'" />
    </div>
  </article>
</template>

<style scoped>
.nl-scene {
  box-sizing: border-box;
  width: 100%;
  max-width: var(--page-width);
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
  position: relative;
  min-height: 100%;
}
</style>
