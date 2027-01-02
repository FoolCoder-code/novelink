import { ref, type Ref } from 'vue'
import type { Slot, SlotKind } from '@/api/world'
import { setProjectSlotOverride, updateProjectSlot, updateSlot } from '@/api/world'
import { autoWidth, GRID_EIGHTHS, slotWidth, withWidth } from '@/db/slots'
import { useDbStore } from '@/stores/db'
import { useToastStore } from '@/stores/toast'

/** Kinds whose content is one line of text, so its width can be measured. The others fit by kind. */
const TEXT_KINDS: SlotKind[] = ['TEXT', 'NUMBER', 'DATE', 'DATE_RANGE', 'SELECT']

/** Group slots are read-only in a project, and system slots such as the time slot are fixed. */
export function canResize(slot: Slot): boolean {
  return slot.origin !== 'group' && slot.systemKey === null
}

export function gridMetrics(grid: HTMLElement): { unit: number; gap: number } {
  const gap = parseFloat(getComputedStyle(grid).columnGap) || 0
  return { unit: (grid.clientWidth - gap * (GRID_EIGHTHS - 1)) / GRID_EIGHTHS, gap }
}

function textWidth(el: HTMLElement, text: string): number {
  const style = getComputedStyle(el)
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return 0
  ctx.font = style.font
  const box = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const
  return ctx.measureText(text).width + box.reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0)
}

/** The fewest eighths whose cell holds the field's text and its label row. Other kinds use their automatic width. */
export function fitWidth(cell: HTMLElement, kind: SlotKind, grid: HTMLElement): number {
  if (!TEXT_KINDS.includes(kind)) return autoWidth(kind)
  const control = cell.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')
  const head = cell.querySelector<HTMLElement>('.nl-slot__head')
  const text = control instanceof HTMLSelectElement ? (control.selectedOptions[0]?.text ?? '') : (control?.value ?? '')
  const headGap = head ? parseFloat(getComputedStyle(head).columnGap) || 0 : 0
  // The type text box stretches to fill the row, so it counts by its text.
  const childWidth = (el: HTMLElement) => (el.classList.contains('nl-slot__type') ? textWidth(el, el.textContent ?? '') : el.offsetWidth)
  const headWidth = head ? [...head.children].reduce((sum, el) => sum + childWidth(el as HTMLElement) + headGap, 0) : 0
  // 24px keeps the text clear of the grip and the select arrow.
  const needed = Math.max(control ? textWidth(control, text) + 24 : 0, headWidth)
  const { unit, gap } = gridMetrics(grid)
  return Math.min(GRID_EIGHTHS, Math.max(1, Math.ceil((needed + gap) / (unit + gap))))
}

/** Width of each entry-page cell, including edits made on the page. A saved width writes the slot, so it applies to every entry. */
export function useCellWidth(typeId: Ref<string>) {
  const db = useDbStore()
  const toast = useToastStore()
  const saved = ref<Record<string, number | null>>({})
  const live = ref<{ id: string; width: number } | null>(null)

  function current(slot: Slot): Slot {
    return db.slots[typeId.value]?.find((s) => s.id === slot.id) ?? slot
  }

  function stored(slot: Slot): number | null {
    return slot.id in saved.value ? saved.value[slot.id] : slotWidth(current(slot).optionsJson)
  }

  function widthOf(slot: Slot): number {
    if (live.value?.id === slot.id) return live.value.width
    return stored(slot) ?? autoWidth(slot.kind)
  }

  const isAuto = (slot: Slot) => stored(slot) === null

  async function save(slot: Slot, width: number | null): Promise<void> {
    const now = current(slot)
    const optionsJson = withWidth(now.kind, now.optionsJson, width)
    const write = slot.origin === 'project' ? updateProjectSlot : slot.origin === 'overridden' ? setProjectSlotOverride : updateSlot
    try {
      const next = await write(slot.id, now.name, now.required, now.showInList, optionsJson)
      db.slots = {
        ...db.slots,
        [typeId.value]: (db.slots[typeId.value] ?? []).map((s) => (s.id === slot.id ? { ...next, origin: s.origin } : s)),
      }
      saved.value = { ...saved.value, [slot.id]: width }
    } catch (e) {
      toast.pushError(e)
    } finally {
      live.value = null
    }
  }

  function reset() {
    saved.value = {}
    live.value = null
  }

  return { widthOf, isAuto, save, live, reset }
}
