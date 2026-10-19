import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createEventLink, deleteEventLink, listEventLinks, type EventLink, type EventSide } from '@/api/timeline'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

/** How long a moved event keeps its highlight. */
const MOVED_MS = 1600

interface ShiftReport {
  moved?: string[]
  blocked?: string[]
}

/** Event links of the open project, and the moved events of the last write. */
export const useEventLinksStore = defineStore('eventLinks', () => {
  const toast = useToastStore()
  const links = ref<EventLink[]>([])
  const moved = ref<string[]>([])
  let clearMoved: ReturnType<typeof setTimeout> | undefined

  async function load(): Promise<void> {
    try {
      links.value = await listEventLinks()
    } catch (e) {
      toast.pushError(e, labelNow('無法載入事件連結。', 'Could not load event links.'))
    }
  }

  async function create(aEntryId: string, aSide: EventSide, bEntryId: string, bSide: EventSide): Promise<boolean> {
    try {
      await createEventLink(aEntryId, aSide, bEntryId, bSide)
      return true
    } catch (e) {
      toast.pushError(e, labelNow('無法建立連結。', 'Could not create the link.'))
      return false
    } finally {
      await load()
    }
  }

  async function remove(id: string): Promise<boolean> {
    try {
      await deleteEventLink(id)
      return true
    } catch (e) {
      toast.pushError(e, labelNow('無法刪除連結。', 'Could not delete the link.'))
      return false
    } finally {
      await load()
    }
  }

  /** One notice for a write's shifts. Highlights the moved events and returns the blocked ones. */
  function reportShift(write: ShiftReport): string[] {
    const shifted = write.moved ?? []
    const blocked = write.blocked ?? []
    if (shifted.length === 0 && blocked.length === 0) return []
    toast.push(
      labelNow(
        `${shifted.length} 個事件已位移 / ${blocked.length} 個事件未能位移`,
        `${shifted.length} events moved / ${blocked.length} events could not move`,
      ),
      blocked.length > 0 ? 'error' : 'info',
    )
    highlight(shifted)
    return blocked
  }

  function highlight(ids: string[]) {
    clearTimeout(clearMoved)
    moved.value = ids
    clearMoved = setTimeout(() => (moved.value = []), MOVED_MS)
  }

  return { links, moved, load, create, remove, reportShift }
})
