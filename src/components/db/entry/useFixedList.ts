import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

const GAP = 4
const EDGE = 8

/**
 * Keeps a dropdown under (or, with no room, over) its input while it is open, with `position: fixed`.
 * A fixed list is not clipped by the table's scroll box. A backdrop-filter ancestor becomes its containing block,
 * so the origin is measured first and the offset taken off.
 */
export function useFixedList(anchor: Ref<HTMLElement | null>, list: Ref<HTMLElement | null>, open: Ref<boolean>) {
  function place() {
    const a = anchor.value
    const l = list.value
    if (!a || !l) return
    const box = a.getBoundingClientRect()
    l.style.position = 'fixed'
    l.style.top = '0px'
    l.style.left = '0px'
    l.style.right = 'auto'
    l.style.bottom = 'auto'
    l.style.margin = '0'
    const origin = l.getBoundingClientRect()
    const height = l.offsetHeight
    const room = window.innerHeight - box.bottom - EDGE
    const above = height > room && box.top > room
    const top = above ? box.top - height - GAP : box.bottom + GAP
    l.style.top = `${top - origin.top}px`
    l.style.left = `${box.left - origin.left}px`
    l.style.minWidth = `${box.width}px`
  }
  function track() {
    void nextTick(place)
  }
  watch(open, (value) => {
    if (value) {
      track()
      window.addEventListener('scroll', place, true)
      window.addEventListener('resize', place)
    } else {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', place, true)
    window.removeEventListener('resize', place)
  })
  return { place: track }
}
