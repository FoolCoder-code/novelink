<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue'
import { useRouter } from 'vue-router'
import { Search } from 'lucide-vue-next'
import { listEntrySummaries } from '@/api/summary'
import { listEntryAliases } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useUndo } from '@/composables/useUndo'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { actionCommands, filterCommands, type PaletteContext, type PaletteSection } from '@/palette/commands'
import { createEntrySearch, type EntryHit } from '@/palette/entrySearch'
import { useDbStore } from '@/stores/db'
import { usePaletteStore } from '@/stores/palette'
import { useSessionStore } from '@/stores/session'
import { useThemeStore } from '@/stores/theme'
import { useToastStore } from '@/stores/toast'
import { debounce } from '@/utils/debounce'

interface Row {
  key: string
  section: PaletteSection
  title: string
  note?: string
  meta?: string
  shape?: string
  color?: string
  icon?: Component
  run: () => unknown
}

const LISTBOX_ID = 'nl-palette-list'
const SEARCH_DELAY = 150
const SECTION_ORDER: readonly PaletteSection[] = ['entries', 'manuscript', 'actions']

const label = useLabel()
const palette = usePaletteStore()
const session = useSessionStore()
const db = useDbStore()
const router = useRouter()
const theme = useThemeStore()
const toast = useToastStore()
const versionSwitch = useVersionSwitch()
const { entryPath } = useEntryNavigation()

const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const selected = ref(0)
const entryHits = ref<EntryHit[]>([])
// The trimmed query whose entry search has finished. Keeps "no results" from showing early.
const resolvedQuery = ref('')

const entrySearch = createEntrySearch(
  {
    nameMatches: (text) => db.lookup.search(text, null),
    listEntries: async () =>
      (await listEntrySummaries(null)).map(({ id, name, typeId }) => ({ id, name, typeId })),
    primaryAlias: async (entryId) => (await listEntryAliases(entryId)).find((a) => a.isPrimary)?.text ?? null,
  },
  (error) => toast.pushError(error),
)

const runUndo = useUndo()
const context = computed<PaletteContext>(() => ({
  scope: session.scope,
  hasSession: session.hasSession,
  versionMode: versionSwitch.mode.value,
  canSwitchVersion: versionSwitch.canSwitch.value,
  navigate: (path) => router.push(path),
  toggleTheme: () => {
    theme.choice = theme.choice === 'dark' ? 'light' : 'dark'
  },
  switchVersion: () => versionSwitch.switchTo(),
  undo: runUndo,
}))

const entryRows = computed<Row[]>(() =>
  entryHits.value.map((hit) => {
    const type = db.typeById(hit.typeId)?.entryType
    return {
      key: `entry-${hit.id}`,
      section: 'entries',
      title: hit.name,
      note: hit.matchedAlias === null ? undefined : label(`別名「${hit.matchedAlias}」符合`, `Alias "${hit.matchedAlias}" matches`),
      meta: type?.name,
      shape: type?.shape,
      color: type?.color,
      run: () => router.push(entryPath(hit.typeId, hit.id)),
    }
  }),
)

const actionRows = computed<Row[]>(() =>
  filterCommands(actionCommands(session.scope), query.value, context.value, label).map((command) => ({
    key: command.id,
    section: command.section,
    title: command.label(label, context.value),
    meta: command.shortcut,
    icon: command.icon,
    run: () => command.run(context.value),
  })),
)

const rowsBySection = computed<Record<PaletteSection, Row[]>>(() => ({
  entries: entryRows.value,
  // Manuscript results arrive with the manuscript provider. Until then the section stays hidden.
  manuscript: [],
  actions: actionRows.value,
}))

const sectionTitles = computed<Record<PaletteSection, string>>(() => ({
  entries: label('條目', 'Entries'),
  manuscript: label('稿件', 'Manuscript'),
  actions: label('動作', 'Actions'),
}))

const sections = computed(() =>
  SECTION_ORDER.map((id) => ({ id, title: sectionTitles.value[id], rows: rowsBySection.value[id] })).filter(
    (section) => section.rows.length > 0,
  ),
)

const flatRows = computed(() => sections.value.flatMap((section) => section.rows))
const indexByKey = computed(() => new Map(flatRows.value.map((row, index) => [row.key, index])))
const cursor = computed(() => (flatRows.value.length === 0 ? -1 : Math.min(selected.value, flatRows.value.length - 1)))
const activeOptionId = computed(() => (cursor.value < 0 ? undefined : optionId(cursor.value)))
const showEmpty = computed(
  () => flatRows.value.length === 0 && resolvedQuery.value === query.value.trim(),
)

function optionId(index: number): string {
  return `nl-palette-option-${index}`
}

function groupHeadingId(section: PaletteSection): string {
  return `nl-palette-group-${section}`
}

function step(delta: number) {
  const count = flatRows.value.length
  if (count === 0) return
  selected.value = (cursor.value + delta + count) % count
}

async function runRow(row: Row | undefined) {
  if (!row) return
  palette.close()
  try {
    await row.run()
  } catch (error) {
    toast.pushError(error)
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  const count = flatRows.value.length
  switch (event.key) {
    case 'ArrowDown':
      step(1)
      break
    case 'ArrowUp':
      step(-1)
      break
    case 'Home':
      if (count > 0) selected.value = 0
      break
    case 'End':
      if (count > 0) selected.value = count - 1
      break
    case 'Enter':
      void runRow(flatRows.value[cursor.value])
      break
    default:
      return
  }
  event.preventDefault()
}

// The input is the only focusable control, so Tab has nowhere to go but back to it.
function trapTab(event: KeyboardEvent) {
  event.preventDefault()
}

async function searchEntries(text: string) {
  if (!session.hasSession) {
    entryHits.value = []
    resolvedQuery.value = text
    return
  }
  const hits = await entrySearch.search(text)
  if (hits === null) return
  entryHits.value = hits
  resolvedQuery.value = text
}

const runSearch = debounce((text: string) => void searchEntries(text), SEARCH_DELAY)

watch(query, (value) => {
  selected.value = 0
  const text = value.trim()
  if (text === '') {
    // Bumps the search generation so a pending result for old text is dropped.
    void entrySearch.search('')
    entryHits.value = []
    resolvedQuery.value = ''
    return
  }
  runSearch.call(text)
})

watch(
  () => palette.isOpen,
  async (open) => {
    if (!open) {
      entrySearch.reset()
      return
    }
    query.value = ''
    selected.value = 0
    entryHits.value = []
    resolvedQuery.value = ''
    entrySearch.reset()
    if (session.hasSession) void versionSwitch.loadCandidates()
    await nextTick()
    inputEl.value?.focus()
  },
)

watch(cursor, (index) => {
  if (index >= 0) document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' })
})
</script>

<template>
  <div v-if="palette.isOpen" class="nl-palette-scrim" @pointerdown.self="palette.close()">
    <section
      class="nl-palette"
      role="dialog"
      aria-modal="true"
      :aria-label="label('指令面板', 'Command palette')"
      @keydown.esc.stop.prevent="palette.close()"
      @keydown.tab="trapTab"
    >
      <div class="nl-palette__search">
        <Search class="nl-palette__glyph" aria-hidden="true" />
        <input
          ref="inputEl"
          v-model="query"
          class="nl-palette__input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          autocomplete="off"
          spellcheck="false"
          :aria-controls="LISTBOX_ID"
          :aria-activedescendant="activeOptionId"
          :aria-label="label('搜尋條目或輸入指令', 'Search entries or enter a command')"
          :placeholder="label('搜尋條目或輸入指令', 'Search entries or enter a command')"
          @keydown="onKeydown"
        />
        <span class="nl-palette__esc" aria-hidden="true">Esc</span>
      </div>

      <div :id="LISTBOX_ID" class="nl-palette__list" role="listbox" :aria-label="label('結果', 'Results')">
        <div
          v-for="section in sections"
          :key="section.id"
          class="nl-palette__group"
          role="group"
          :aria-labelledby="groupHeadingId(section.id)"
        >
          <div :id="groupHeadingId(section.id)" class="nl-palette__heading" role="presentation">{{ section.title }}</div>
          <div
            v-for="row in section.rows"
            :id="optionId(indexByKey.get(row.key) ?? -1)"
            :key="row.key"
            class="nl-palette__row"
            :class="{ 'nl-palette__row--active': indexByKey.get(row.key) === cursor }"
            role="option"
            :aria-selected="indexByKey.get(row.key) === cursor"
            @pointermove="selected = indexByKey.get(row.key) ?? 0"
            @click="runRow(row)"
          >
            <EntityShape v-if="row.shape" :shape="row.shape" :color="row.color ?? ''" :size="12" />
            <component :is="row.icon" v-else-if="row.icon" class="nl-palette__icon" aria-hidden="true" />
            <span class="nl-palette__title">{{ row.title }}</span>
            <span v-if="row.note" class="nl-palette__note">{{ row.note }}</span>
            <span class="nl-palette__meta">{{ row.meta }}</span>
          </div>
        </div>
      </div>

      <p v-if="showEmpty" class="nl-palette__empty" role="status">{{ label('沒有符合的項目', 'No matching items') }}</p>

      <footer class="nl-palette__footer">
        <span class="nl-palette__key">{{ label('↑↓ 選擇', '↑↓ Select') }}</span>
        <span class="nl-palette__key">{{ label('Enter 開啟', 'Enter Open') }}</span>
        <span class="nl-palette__key">{{ label('Esc 關閉', 'Esc Close') }}</span>
        <span class="nl-palette__hint" :title="label('條目名稱與別名皆可搜尋', 'Entry names and aliases are searchable')">{{ label('條目名稱與別名皆可搜尋', 'Entry names and aliases are searchable') }}</span>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.nl-palette-scrim {
  position: fixed;
  inset: 0;
  z-index: var(--layer-palette);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 120px 16px 0;
  background: var(--scrim);
}

.nl-palette {
  width: 640px;
  max-width: 100%;
  align-self: flex-start;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface-2);
  color: var(--ink);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-popover);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 22px;
  animation: nl-palette-in var(--dur-base) var(--ease-out);
}

@keyframes nl-palette-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
}

.nl-palette__search {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 52px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
}

.nl-palette__glyph {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--ink-muted);
}

.nl-palette__input {
  flex: 1;
  min-width: 0;
  height: var(--control-lg);
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 16px;
}

.nl-palette__input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-palette__esc,
.nl-palette__footer {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}

.nl-palette__list {
  max-height: 60vh;
  overflow-y: auto;
  padding: 4px 8px 8px;
}

.nl-palette__heading {
  padding: 8px 12px 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  letter-spacing: 0.04em;
  color: var(--ink-muted);
}

.nl-palette__row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 14px;
}

.nl-palette__row--active {
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-palette__icon {
  flex: none;
  width: 14px;
  height: 14px;
}

.nl-palette__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nl-palette__note {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-palette__meta {
  margin-left: auto;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}

.nl-palette__empty {
  margin: 0;
  padding: 12px 16px 16px;
  color: var(--ink-muted);
}

.nl-palette__footer {
  display: flex;
  gap: 16px;
  align-items: center;
  height: 32px;
  padding: 0 16px;
  border-top: 1px solid var(--border);
  background: var(--surface-0);
}

.nl-palette__key {
  flex: none;
  white-space: nowrap;
}

.nl-palette__hint {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


@media (prefers-reduced-motion: reduce) {
  .nl-palette {
    animation: none;
  }
}
</style>
