import { computed, nextTick, ref, type Ref } from 'vue'
import { resolveMention, resolveMentionIds } from '@/api/mention'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listDerivedAliases, listRelationEnds, listSharedAliases } from '@/api/timeline'
import { listSlots } from '@/api/world'
import { edges } from '@/composables/useTipPlacement'
import { mentionTriggerAt, type MentionTrigger } from '@/db/mention'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import type { MentionRef } from '@/mention/anchors'
import { resolveRefs } from '@/mention/convert'
import { literalOf } from '@/mention/literal'
import { pickerAction } from '@/mention/pickerKeys'
import { linkByKey, entryItems, keyItems, slotItems, valueItems, type KindLink, type Next, type PickItem } from '@/mention/pickItems'
import { useToastStore } from '@/stores/toast'

export interface TextRange {
  start: number
  end: number
}

/** Where a line of text is, in window coordinates. */
export type LineBox = Pick<DOMRect, 'left' | 'top' | 'bottom'>

const GAP = 4

interface PickerHost {
  field: Ref<HTMLElement | null>
  /** The line the caret is on, at the caret. Null when the browser cannot say. */
  caretBox: () => LineBox | null
  /** Replaces the range with the text, puts the caret at `at` in it, and returns the caret. */
  replaceRange: (range: TextRange, text: string, at?: number) => number
  /** Makes the range a mention anchor on the reference. */
  anchorRange: (range: TextRange, text: string, ref: MentionRef) => void
}

/**
 * Typing `@` or `＠` offers the plain character or a `{{…}}` mention. The mention picker goes from entries, to relation
 * kinds with their holders, to index values; or, after a dot, to the entry's fields. Each pick opens the next stage until
 * a mention is anchored.
 */
export function useMentionPicker(host: PickerHost) {
  const label = useLabel()
  const { minimal } = useInterfaceLevel()
  const open = ref(false)
  const items = ref<PickItem[]>([])
  const active = ref(0)
  const pickerStyle = ref<Record<string, string>>({})

  /** The `@` to caret range the picker replaces. Null when no picker is open. */
  let pickRange: TextRange | null = null
  let requestSeq = 0
  /** What was typed when the list of entries came up. A composition may close the list before its colon arrives. */
  let entryQuery: string | null = null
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

  /** Below the line, or above it when there is more room, and always inside the box that shows the field. */
  function placePicker(line: LineBox | null = host.caretBox(), width = 240, height = 240) {
    const field = host.field.value
    if (!field) return
    const box = field.getBoundingClientRect()
    const at = line ?? box
    const view = edges(field)
    const under = view.bottom - at.bottom - GAP
    const over = at.top - view.top - GAP
    const above = under < height && over > under
    const left = Math.max(view.left + GAP, Math.min(at.left, view.right - width - 2 * GAP))
    pickerStyle.value = {
      left: `${left - box.left}px`,
      ...(above ? { bottom: `${box.bottom - at.top + GAP}px` } : { top: `${at.bottom - box.top + GAP}px` }),
      maxHeight: `${Math.max(80, Math.min(height, above ? over : under))}px`,
    }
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

  /** Without aliases in the interface, a relation offers its two names only. */
  async function derivedAliases(entryId: string) {
    const list = await listDerivedAliases(entryId)
    return minimal.value ? list.map((alias) => ({ ...alias, aliasesEnabled: false })) : list
  }

  /** The relations that lead away from the source entry, each as the entry at its other end holds it. */
  async function relationLinks(entryId: string, handle: string): Promise<KindLink[]> {
    const entries = (entryList ??= await listLiveEntries())
    const links: KindLink[] = []
    for (const { relation } of await listRelationEnds(entryId)) {
      const holderId = relation.sourceEntryId === entryId ? relation.targetEntryId : relation.sourceEntryId
      const holder = entries.find((e) => e.id === holderId)
      const alias = (await derivedAliases(holderId)).find(
        (a) => a.head === relation.kind && a.otherHandle.toLowerCase() === handle.toLowerCase(),
      )
      if (holder && alias) links.push({ holder: holder.handle, name: holder.name, alias })
    }
    return links
  }

  async function keyStage(handle: string, query: string): Promise<PickItem[]> {
    const found = await resolveMention(`@${handle}`)
    if (found.status !== 'resolved') return []
    const links = await relationLinks(found.entryId, handle)
    return keyItems(found.entryId, handle, links, query, label('主要', 'Primary'))
  }

  /** `char` is the sign that was typed, so the plain choice keeps its width. */
  function atStage(char: string): PickItem[] {
    return [
      { key: 'at', label: char, detail: label('純文字', 'Plain text'), text: char },
      { key: 'braces', label: '{{…}}', detail: label('提及條目', 'Mention an entry'), text: '{{}}', next: { stage: 'entries' } },
    ]
  }

  async function valueStage(handle: string, key: string, idxQuery: string): Promise<PickItem[]> {
    const found = await resolveMention(`@${handle}`)
    if (found.status !== 'resolved') return []
    const alias = linkByKey(await derivedAliases(found.entryId), key)
    const shared = alias ? (await listSharedAliases(alias.otherEntryId)).find((s) => s.otherEntryId === found.entryId)?.text : undefined
    const words = { target: label('對方名稱', 'The entry'), shared: label('共同別名', 'Shared alias'), kind: label('關係名稱', 'The relation') }
    return valueItems({ id: found.entryId, handle, name: found.display }, alias, idxQuery, words, shared ?? null)
  }

  /** The entry's fields, each with the value its link would show. */
  async function slotStage(handle: string, query: string): Promise<PickItem[]> {
    const entries = (entryList ??= await listLiveEntries())
    const key = (h: string) => h.normalize('NFC').toLowerCase()
    const entry = entries.find((e) => key(e.handle) === key(handle))
    if (!entry) return []
    const slots = await listSlots(entry.typeId)
    const resolved = await resolveRefs(slots.map((slot) => ({ entryId: entry.id, slotId: slot.id })))
    return slotItems(entry, slots, resolved, query, {
      empty: label('空白', 'Empty'),
      unsupported: label('尚未支援', 'Not supported yet'),
      notice: label('這種欄位還不能顯示在內文中', "This kind of field can't show in the text yet"),
    })
  }

  function loadStage(t: MentionTrigger): Promise<PickItem[]> {
    if (t.stage === 'at') return Promise.resolve(atStage(t.char))
    if (t.stage === 'entry') return entryStage(t.query)
    if (t.stage === 'key') return keyStage(t.handle, t.query)
    if (t.stage === 'slot') return slotStage(t.handle, t.query)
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
    // The mirror shows the typed text from the next tick, and the place is measured on it.
    await nextTick()
    if (seq !== requestSeq) return
    items.value = found
    active.value = 0
    placePicker()
    open.value = true
  }

  async function refresh(value: string, caret: number) {
    const t = mentionTriggerAt(value, caret)
    if (!t) return close()
    const range = { start: t.start, end: t.end }
    // A colon or a dot after part of a name takes the entry that the list stands on, and goes on to its relations or fields.
    const step = t.stage === 'key' || t.stage === 'slot' ? t : undefined
    const chosen = step && step.query === '' && step.handle === entryQuery ? listedEntry(step.handle) : undefined
    if (chosen) return openNext(chosen, range, step!.stage === 'slot' ? '.' : ':')
    entryQuery = t.stage === 'entry' ? t.query : null
    pickRange = range
    await showItems(() => loadStage(t))
  }

  function finishRange(range: TextRange, text: string, ref: MentionRef) {
    close()
    host.anchorRange(range, text, ref)
  }

  const hint = computed(() =>
    items.value[active.value]?.next?.stage === 'keys' ? label('Enter 連結　「:」選關係　「.」選欄位', 'Enter links · “:” for relations · “.” for fields') : '',
  )

  /** Opens the next stage in the braces that follow the chosen text. With no items, the entry itself becomes the anchor. */
  async function openStage(next: Next, range: TextRange) {
    pickRange = range
    if (next.stage === 'entries') entryQuery = ''
    await showItems(
      () => {
        if (next.stage === 'entries') return entryStage('')
        if (next.stage === 'slots') return slotStage(next.handle, '')
        return next.stage === 'keys' ? keyStage(next.handle, '') : valueStage(next.handle, next.key, '')
      },
      () => (next.stage === 'keys' ? finishRange(range, literalOf(next.handle), next.ref) : close()),
    )
  }

  /** The active entry of the list. One whose handle is typed in full goes first, unless the user moved in the list. */
  function listedEntry(typed: string) {
    const exact = active.value === 0 ? items.value.find((i) => i.next?.stage === 'keys' && i.next.handle === typed) : undefined
    const next = (exact ?? items.value[active.value])?.next
    return next?.stage === 'keys' ? next : undefined
  }

  /** Takes the listed entry on to its relations after a colon, or to its fields after a dot. */
  async function openNext(next: Extract<Next, { stage: 'keys' }>, range: TextRange, sign: ':' | '.') {
    close()
    entryQuery = null
    const caret = host.replaceRange(range, `{{${next.handle}${sign}}}`, next.handle.length + 3)
    await openStage(sign === ':' ? next : { stage: 'slots', handle: next.handle }, { start: range.start, end: caret + 2 })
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
    if (item.next && !item.ref) {
      close()
      const caret = host.replaceRange(range, item.text, item.text.length - 2)
      void openStage(item.next, { start: range.start, end: caret + 2 })
      return
    }
    if (!item.ref) return close()
    finishRange(range, item.text, item.ref)
    if (item.notice) useToastStore().push(item.notice, 'info')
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

  return { open, items, active, hint, pickerStyle, placePicker, close, endSession, refresh, accept, openBraces, onKeydown }
}
