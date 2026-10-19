import { computed, ref, type Ref } from 'vue'
import { resolveMention, resolveMentionIds } from '@/api/mention'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listDerivedAliases, listRelationEnds } from '@/api/timeline'
import { mentionTriggerAt, type MentionTrigger } from '@/db/mention'
import { useLabel } from '@/i18n/label'
import type { MentionRef } from '@/mention/anchors'
import { literalOf } from '@/mention/literal'
import { pickerAction } from '@/mention/pickerKeys'
import { aliasByKey, entryItems, keyItems, valueItems, type KindLink, type Next, type PickItem } from '@/mention/pickItems'

export interface TextRange {
  start: number
  end: number
}

interface PickerHost {
  field: Ref<HTMLElement | null>
  /** Replaces the range with the text, puts the caret at `at` in it, and returns the caret. */
  replaceRange: (range: TextRange, text: string, at?: number) => number
  /** Makes the range a mention anchor on the reference. */
  anchorRange: (range: TextRange, text: string, ref: MentionRef) => void
}

/**
 * Typing `@` offers the plain character or a `{{…}}` mention. The mention picker goes from entries, to relation
 * kinds with their holders, to index values. Each pick opens the next stage until a mention is anchored.
 */
export function useMentionPicker(host: PickerHost) {
  const label = useLabel()
  const open = ref(false)
  const items = ref<PickItem[]>([])
  const active = ref(0)
  const pos = ref({ top: 0, left: 0 })
  const pickerStyle = computed(() => ({ top: `${pos.value.top}px`, left: `${pos.value.left}px` }))

  /** The `@` to caret range the picker replaces. Null when no picker is open. */
  let pickRange: TextRange | null = null
  let requestSeq = 0
  /** Entries for stage one. Fetched once per edit session, then kept until blur. */
  let entryList: EntrySummary[] | null = null

  function close() {
    open.value = false
    pickRange = null
    requestSeq++
  }

  /** Drops the cached entries and closes the picker. Called on blur. */
  function endSession() {
    entryList = null
    close()
  }

  /** Below the field, flipped above when that would leave the viewport, clamped to its width. */
  function placePicker(width = 240, height = 240) {
    const field = host.field.value
    if (!field) return
    const box = field.getBoundingClientRect()
    const below = box.bottom + height > window.innerHeight
    const top = below ? -height - 4 : field.offsetHeight + 4
    const maxLeft = Math.max(0, window.innerWidth - box.left - width - 8)
    pos.value = { top, left: Math.min(0, maxLeft) }
  }

  /** Drops entries the resolver cannot find, such as ones deleted after the list was built. */
  async function listLiveEntries(): Promise<EntrySummary[]> {
    const list = await listEntrySummaries(null)
    const results = await resolveMentionIds(list.map((s) => ({ entryId: s.id })))
    return list.filter((_, i) => results[i]?.status === 'ok')
  }

  async function entryStage(query: string): Promise<PickItem[]> {
    entryList ??= await listLiveEntries()
    return entryItems(entryList, query)
  }

  /** The relations of the source entry, each with the holder's alias that names the source. */
  async function relationLinks(entryId: string, handle: string): Promise<KindLink[]> {
    const entries = (entryList ??= await listLiveEntries())
    const links: KindLink[] = []
    for (const { relation } of await listRelationEnds(entryId)) {
      const holderId = relation.sourceEntryId === entryId ? relation.targetEntryId : relation.sourceEntryId
      const holder = entries.find((e) => e.id === holderId)
      const alias = (await listDerivedAliases(holderId)).find(
        (a) => a.aliasesEnabled && a.head === relation.kind && a.otherHandle.toLowerCase() === handle.toLowerCase(),
      )
      if (holder && alias) links.push({ holder: holder.handle, alias })
    }
    return links
  }

  async function keyStage(handle: string, query: string): Promise<PickItem[]> {
    const found = await resolveMention(`@${handle}`)
    if (found.status !== 'resolved') return []
    const links = await relationLinks(found.entryId, handle)
    return keyItems(found.entryId, handle, links, query, label('主要', 'Primary'))
  }

  function atStage(): PickItem[] {
    return [
      { key: 'at', label: '@', detail: label('純文字', 'Plain text'), text: '@' },
      { key: 'braces', label: '{{…}}', detail: label('提及條目', 'Mention an entry'), text: '{{}}', next: { stage: 'entries' } },
    ]
  }

  async function valueStage(handle: string, key: string, idxQuery: string): Promise<PickItem[]> {
    const found = await resolveMention(`@${handle}`)
    if (found.status !== 'resolved') return []
    const aliases = await listDerivedAliases(found.entryId)
    return valueItems(found.entryId, handle, aliasByKey(aliases, key), idxQuery)
  }

  function loadStage(t: MentionTrigger): Promise<PickItem[]> {
    if (t.stage === 'at') return Promise.resolve(atStage())
    if (t.stage === 'entry') return entryStage(t.query)
    if (t.stage === 'key') return keyStage(t.handle, t.query)
    return valueStage(t.handle, t.key, t.idx)
  }

  /** Opens the picker with the items of a load. An empty load runs `onEmpty`, or closes the picker. */
  async function showItems(load: () => Promise<PickItem[]>, onEmpty?: () => void) {
    const seq = ++requestSeq
    const found = await load()
    if (seq !== requestSeq) return
    if (found.length === 0) {
      if (onEmpty) onEmpty()
      else close()
      return
    }
    items.value = found
    active.value = 0
    open.value = true
    placePicker()
  }

  async function refresh(value: string, caret: number) {
    const t = mentionTriggerAt(value, caret)
    if (!t) return close()
    pickRange = { start: t.start, end: t.end }
    await showItems(() => loadStage(t))
  }

  function finishRange(range: TextRange, text: string, ref: MentionRef) {
    close()
    host.anchorRange(range, text, ref)
  }

  /** Opens the next stage in the braces that follow the chosen text. With no items, the entry itself becomes the anchor. */
  async function openStage(next: Next, range: TextRange) {
    pickRange = range
    await showItems(
      () => {
        if (next.stage === 'entries') return entryStage('')
        return next.stage === 'keys' ? keyStage(next.handle, '') : valueStage(next.handle, next.key, '')
      },
      () => (next.stage === 'keys' ? finishRange(range, literalOf(next.handle), next.ref) : close()),
    )
  }

  /** Inserts `{{}}` over the range with the caret inside it, and opens the entry stage. */
  function openBraces(range: TextRange) {
    close()
    const caret = host.replaceRange(range, '{{}}', 2)
    void openStage({ stage: 'entries' }, { start: range.start, end: caret + 2 })
  }

  function accept(item: PickItem) {
    const range = pickRange
    if (!range) return
    if (item.next) {
      close()
      const caret = host.replaceRange(range, item.text, item.text.length - 2)
      void openStage(item.next, { start: range.start, end: caret + 2 })
      return
    }
    if (item.ref) finishRange(range, item.text, item.ref)
    else close()
  }

  function move(step: number) {
    const n = items.value.length
    if (n === 0) return
    active.value = (active.value + step + n) % n
  }

  function onKeydown(event: KeyboardEvent) {
    const action = pickerAction(event)
    if (!open.value || !action) return
    if (action === 'down') move(1)
    else if (action === 'up') move(-1)
    else if (action === 'confirm') {
      const item = items.value[active.value]
      if (item) accept(item)
    } else close()
    event.preventDefault()
  }

  return { open, items, active, pickerStyle, placePicker, close, endSession, refresh, accept, openBraces, onKeydown }
}
