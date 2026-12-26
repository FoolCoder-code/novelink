import { defineStore } from 'pinia'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { runUndo, setUndoPage, type Undone } from '@/api/undo'
import { labelNow } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useTypeHealthStore } from '@/stores/typeHealth'

type Reload = () => unknown

const NOUNS: Record<string, () => string> = {
  entry_types: () => labelNow('類型', 'type'),
  entries: () => labelNow('條目', 'entry'),
  manuscript_nodes: () => labelNow('章節樹', 'manuscript'),
  calendar_rulesets: () => labelNow('曆法', 'calendar'),
  calendar_months: () => labelNow('曆法', 'calendar'),
  lanes: () => labelNow('軌道', 'lane'),
  relations: () => labelNow('關係', 'relation'),
  relation_overrides: () => labelNow('關係', 'relation'),
  relation_aliases: () => labelNow('別名', 'alias'),
  relation_alias_additions: () => labelNow('別名', 'alias'),
  relation_alias_overrides: () => labelNow('別名', 'alias'),
  slots: () => labelNow('欄位', 'slot'),
  project_slots: () => labelNow('欄位', 'slot'),
  project_slot_overrides: () => labelNow('欄位', 'slot'),
  event_links: () => labelNow('事件連結', 'event link'),
  event_placements: () => labelNow('事件', 'event'),
  event_placement_overrides: () => labelNow('事件', 'event'),
}

/** Tables that hold a part of an entry. Any change there reads as a change of that entry. */
const PARTS = new Set(['event_placements', 'event_placement_overrides', 'calendar_months', 'relation_overrides', 'relation_alias_overrides', 'project_slot_overrides'])

/** For example 「刪除條目「林默」」. */
export function describeUndone(done: Undone): string {
  const noun = NOUNS[done.table]?.()
  const op = noun === undefined || PARTS.has(done.table) ? 'update' : done.op
  const verb = { insert: labelNow('新增', 'add'), update: labelNow('修改', 'edit'), delete: labelNow('刪除', 'delete') }[op]
  const what = `${verb}${labelNow('', ' ')}${noun ?? labelNow('條目', 'entry')}`
  return done.name ? `${what}${labelNow('', ' ')}「${done.name}」` : what
}

/** The page of the action, or the one above it when the thing it shows is gone now. */
export function pageAfter(done: Undone, redo: boolean): string {
  const gone = done.op === (redo ? 'delete' : 'insert')
  const at = gone && done.id ? done.page.indexOf(`/${done.id}`) : -1
  return at < 0 ? done.page : done.page.slice(0, at)
}

/** Ends a delete prompt. Only project data can be undone, and only until the project closes. */
export function deleteNote(): { zh: string; en: string } {
  return useSessionStore().kind === 'project'
    ? { zh: '關閉專案前可以復原。', en: 'You can undo this until the project closes.' }
    : { zh: '此操作無法復原。', en: 'This cannot be undone.' }
}

/** Undo and redo of project data. A page that can reload in place registers with `usePageReload`. */
export const useUndoStore = defineStore('undo', () => {
  const reloads = new Set<Reload>()
  /** Keys the page: a new value builds it again, for pages that cannot reload in place. */
  const generation = ref(0)
  let running = false

  function register(reload: Reload): () => void {
    reloads.add(reload)
    return () => reloads.delete(reload)
  }

  /** `current` is the open page and `go` opens another one. */
  async function run(redo: boolean, current: () => string, go: (page: string) => Promise<unknown>) {
    const toast = useToastStore()
    const session = useSessionStore()
    if (running || !session.hasSession) return
    if (useDirtyStore().isDirty) {
      toast.push(labelNow('有未儲存的變更，請先儲存或捨棄。', 'Save or discard the open changes first.'), 'info')
      return
    }
    running = true
    try {
      const done = await runUndo(redo)
      if (!done) {
        toast.push(redo ? labelNow('沒有可以重做的操作。', 'Nothing to redo.') : labelNow('沒有可以復原的操作。', 'Nothing to undo.'), 'info')
        return
      }
      await loadCalendars()
      const page = pageAfter(done, redo)
      if (page && page !== current()) await go(page)
      await reloadPage()
      const what = describeUndone(done)
      toast.push(redo ? labelNow(`已重做：${what}`, `Redone: ${what}`) : labelNow(`已復原：${what}`, `Undone: ${what}`), 'success')
    } catch (error) {
      toast.pushError(error)
    } finally {
      running = false
    }
  }

  async function loadCalendars() {
    const calendars = useCalendarStore()
    if (calendars.rulesets.length > 0) await calendars.load()
  }

  async function reloadPage() {
    if (reloads.size > 0) await Promise.all([...reloads].map((reload) => reload()))
    else {
      useDbStore().reset()
      generation.value++
    }
    void useTypeHealthStore().refresh()
  }

  /** Reloads what the open page shows, and drops cached data, after the file changed under it. */
  async function refresh() {
    await loadCalendars()
    await reloadPage()
  }

  /** Tells the history where the next actions happen. A group window has no history. */
  function visit(page: string) {
    if (useSessionStore().kind === 'project') setUndoPage(page).catch(() => undefined)
  }

  return { generation, register, refresh, run, visit }
})

/** Lets undo refresh this page in place, so its scroll, zoom and open text stay. */
export function usePageReload(reload: Reload) {
  const undo = useUndoStore()
  let stop: (() => void) | null = null
  onMounted(() => {
    stop = undo.register(reload)
  })
  onBeforeUnmount(() => stop?.())
}
