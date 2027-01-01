<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, toRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, Lock, SkipBack, SkipForward } from 'lucide-vue-next'
import type { EffectiveEvent, EventDate, Lane, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import ContextMenu from '@/components/ContextMenu.vue'
import LaneMark from '@/components/timeline/LaneMark.vue'
import MarqueeText from '@/components/MarqueeText.vue'
import TimelineGuides from '@/components/timeline/TimelineGuides.vue'
import TimelineLinkLayer from '@/components/timeline/TimelineLinkLayer.vue'
import TimelineLinkDots from '@/components/timeline/TimelineLinkDots.vue'
import { nameOffset, TURN_PX } from '@/timeline/linkGeometry'
import { useDotSlide } from '@/timeline/useDotSlide'
import TimelineOrigin from '@/components/timeline/TimelineOrigin.vue'
import type { LaneNeighbors } from '@/timeline/neighbors'
import { labelNow, useLabel } from '@/i18n/label'
import { dateAtIndex, endEdge, formatDate, indexAt, lastIncluded, ordinal, truncateTo } from '@/timeline/date'
import { elapsedText } from '@/timeline/elapsed'
import { dateDraft, toInput, type EventDraft } from '@/timeline/draft'
import { DRAFT_ID, ghostSpan } from '@/timeline/ghost'
import { buildLayout, emptyLane, HAIR_PX, measure, POINT_PX, RANGE_BLOCK_PX, roomyTicks, shownTicks, rowInset, SLIDE_SHARE, type LaneLayout, type PlacedEvent, type PlacedGroup } from '@/timeline/layout'
import { sortEvents, type SortKey } from '@/timeline/list'
import type { LaneAppearance } from '@/timeline/lane'
import { originOf } from '@/timeline/origin'
import { useKeyMotion } from '@/timeline/useKeyMotion'
import { readFoldLocks, writeFoldLocks, type FoldLock } from '@/timeline/foldLocks'
import { useMenuItem, type MenuItem, type MenuRow } from '@/composables/menuModel'
import { createSnapScale, deltaText, DRAG_THRESHOLD_PX, scheduleDate, type Span } from '@/timeline/drag'
import { clampStart, limitSpan, precisionOf, pxPerYear, rangeOf, stepStart, ticksPerYearOn, unitName, type AxisSpan, type Scale } from '@/timeline/scale'
import { GREGORIAN } from '@/timeline/rulesetMath'
import { NO_LANE, laneKeyOf } from '@/timeline/eventList'
import { useDragController } from '@/timeline/useDragController'
import { useKeyboardMove } from '@/timeline/useKeyboardMove'
import type { useSpanSave } from '@/timeline/useSpanSave'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { isKeybindHeld, TIMELINE_CREATE_KEEP_SCALE, useKeybindsStore, type ModifierState } from '@/stores/keybinds'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import { useToastStore } from '@/stores/toast'

interface TrackGesture {
  laneId: string | null
  left: number
  x0: number
  x1: number
  moved: boolean
  /** Whether the keep-scale keybind is held, which snaps the drag to the view's own unit. */
  keepScale: boolean
}

interface ChipDrag {
  item: EffectiveEvent
  x: number
  y: number
  moved: boolean
}

type SpanSave = Pick<ReturnType<typeof useSpanSave>, 'waitIfSaving' | 'formBlocks' | 'saveIssue' | 'commitSpan'>

/** Width of a point marker. A range can never be drawn narrower. */

const props = withDefaults(defineProps<{
  /** The events of this block's calendar. */
  events: EffectiveEvent[]
  /** The lanes of this block's calendar. */
  lanes: Lane[]
  /** Every lane on the page. Keyboard lane moves may reach another calendar, which the save refuses. */
  allLanes?: Lane[]
  /** The calendar this block lays out on. */
  ruleset?: Ruleset
  /** Shown above the axis, so it is set only when the page has more than one block. */
  calendarName?: string | null
  hiddenLanes: string[]
  /** Whether the axis and lane rows show. Otherwise only the tray and caption do. */
  timeline: boolean
  selectedId: string | null
  hasSelection: boolean
  neighbors: LaneNeighbors
  scale: Scale
  /** Multiplies the tick spacing of this block's calendar. */
  zoom: number
  /** Visible left edge in axis years. Null opens the axis at its first event. */
  viewStart: number | null
  sort: SortKey
  projectScope: boolean
  /** The open draft to preview, or null when no event is being created or edited. */
  draft: EventDraft | null
  /** The event being edited, whose chip dims while its ghost shows. */
  editingId: string | null
  /** Whether a created draft's preview centres on its dates. */
  centreDraft: boolean
  /** The page's scroll container, which the lane reveal scrolls. */
  scroller: HTMLElement | null
  caption: string
  spanSave: SpanSave
}>(), { ruleset: () => GREGORIAN, calendarName: null, allLanes: undefined })

const emit = defineEmits<{
  'update:scale': [scale: Scale]
  'update:viewStart': [start: number]
  select: [item: EffectiveEvent]
  create: [start: EventDate, end: EventDate | null, laneId: string | null, unit: Scale]
  schedule: [item: EffectiveEvent, start: EventDate, laneId: string | null]
}>()

const label = useLabel()
const links = useEventLinksStore()
const timelineLayout = useTimelineLayoutStore()
const settings = useSettingsStore()
const toast = useToastStore()
const root = ref<HTMLElement | null>(null)
const viewportEl = ref<HTMLElement | null>(null)
const viewportPx = ref(0)
const nameRun = ref<string | null>(null)
const gesture = ref<TrackGesture | null>(null)
const chipDrag = ref<ChipDrag | null>(null)
const chipDragged = ref(false)

const zoom = computed(() => props.zoom)
const ruleset = computed(() => props.ruleset)
const scale = computed({ get: () => props.scale, set: (next: Scale) => emit('update:scale', next) })
/** The layout style, with a group's count text in the reader's languages so its width is measured right. */
/** Events whose end has a link: a name beside that end leaves the link room to turn. */
const endLinked = computed(() => {
  const ids = new Set<string>()
  for (const l of links.links) {
    if (l.aSide === 'end') ids.add(l.aEntryId)
    if (l.bSide === 'end') ids.add(l.bEntryId)
  }
  return ids
})
const layoutStyle = computed(() => ({
  ...timelineLayout.style,
  groupText: (n: number) => label(`${n} 個事件`, `${n} events`),
  roomBeforeName: (id: string) => (timelineLayout.linkByName === 'gap' && endLinked.value.has(id) ? TURN_PX : 0),
}))
/**
 * Where an outside name sits past its core: left to the stylesheet unless a link at that end needs room, or the
 * event's dots are sliding out and the name moves with them.
 */
function tagX(ids: string[]): string | undefined {
  const linked = timelineLayout.linkByName === 'gap' && ids.some((id) => endLinked.value.has(id))
  const slide = Math.max(0, ...ids.map((id) => slides.value[id] ?? 0))
  return linked || slide > 0 ? `${nameOffset(linked, slide)}px` : undefined
}
const events = computed(() => props.events)
const lanes = computed(() => props.lanes)
const hiddenLanes = computed(() => props.hiddenLanes)
const viewStart = computed(() => props.viewStart)
const { waitIfSaving, formBlocks, saveIssue, commitSpan } = props.spanSave

const layout = computed(() =>
  buildLayout(props.events, props.lanes, scale.value, zoom.value, { start: props.viewStart, years: viewportPx.value / (pxPerYear(scale.value, ruleset.value) * zoom.value) }, timelineLayout.rowPitch, ruleset.value, null, layoutStyle.value),
)
const axisSpan = computed<AxisSpan>(() => limitSpan(viewportPx.value / layout.value.pxPerYear))
const windowStart = computed(() => layout.value.start)
const trackTransform = computed(() => `translateX(${-(windowStart.value - layout.value.from) * layout.value.pxPerYear + slide.value}px)`)
/** Only the ticks near the window are drawn, since a day or hour axis holds far more ticks than fit. Each one draws its gridline. */
const gridTicks = computed(() => {
  const edge = Math.max(1 / ticksPerYearOn(scale.value, ruleset.value), axisSpan.value.viewYears * SLIDE_SHARE)
  const lo = windowStart.value - edge
  const hi = windowStart.value + axisSpan.value.viewYears + edge
  return layout.value.ticks.filter((t) => t.position >= lo && t.position <= hi)
})
/** The labels that fit before the next tick, each showing only the fields that changed. */
// A label a few pixels past the left edge still reads whole, so it counts as in view.
const visibleTicks = computed(() => shownTicks(roomyTicks(gridTicks.value, layout.value.pxPerYear), windowStart.value - LABEL_EDGE_PX / layout.value.pxPerYear))
const tickLeft = (position: number) => `${(position - layout.value.from) * layout.value.pxPerYear}px`
/**
 * Where a chip is drawn. WebKit clamps layout lengths near 2^25 px, about 32 years at the hour scale, so a range
 * reaching far past the view is cut to the view and a margin around it, which keeps its visible part exact.
 */
function drawn(item: PlacedEvent): { left: number; width: number } {
  const { from, pxPerYear: px } = layout.value
  // A keyboard step in motion is drawn where its eased dates are, with the same geometry as the layout.
  const moving = keyMotion.shownOrds(item.event.event.id)
  const raw = !moving
    ? { left: item.x, width: item.width }
    : moving.end === null
      ? { left: (moving.start - from) * px - POINT_PX / 2, width: POINT_PX }
      : { left: (moving.start - from) * px, width: Math.max(HAIR_PX, (moving.end - moving.start) * px) }
  const lo = (windowStart.value - from) * px - 2 * Math.max(viewportPx.value, 1000)
  const hi = (windowStart.value - from) * px + viewportPx.value + 2 * Math.max(viewportPx.value, 1000)
  // A point far off screen stays off screen, just past the margin.
  if (!item.event.event.end) return { left: Math.min(Math.max(raw.left, lo - raw.width), hi), width: raw.width }
  const left = Math.max(raw.left, lo)
  const right = Math.min(raw.left + raw.width, hi)
  return right > left ? { left, width: right - left } : { left: raw.left < lo ? lo - raw.width : hi, width: raw.width }
}
const design = computed(() => timelineLayout.eventDesign)
/** The card design draws a card, unless packing by time left its name no room: then it draws the bare core. */
const cardOf = (item: PlacedEvent) => design.value === 'card' && !item.nameHidden
/**
 * Whether the name sits in a tag beside the core. A core cut off by the view's left edge shows no tag, which would
 * stand where the event is not.
 */
function tagged(item: PlacedEvent): boolean {
  if (design.value === 'card' || item.inside || item.nameHidden) return false
  const { left, width } = drawn(item)
  return left + width >= (windowStart.value - layout.value.from) * layout.value.pxPerYear
}
/** The chip's width: its core, or its card, which is at least as wide as its name. */
function chipWidth(item: PlacedEvent): number {
  const core = drawn(item).width
  return cardOf(item) && item.extent > item.width ? Math.max(core, item.extent) : core
}

/**
 * The tooltip for an event whose name or length does not show in full: a thin one, or one whose name has no room.
 * It is drawn over the whole page, under the event's chip, so no lane or scroll area cuts it off.
 */
const tip = computed(() => {
  const g = hoveredGroup.value
  if (g && !drag.value?.moved) {
    const el = root.value?.querySelector<HTMLElement>(`[data-group="${g.key}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const shown = g.members.slice(0, GROUP_LIST)
    return {
      title: g.text,
      length: null,
      list: shown.map((m) => ({ id: m.event.id, name: m.event.title, when: m.event.start ? formatDate(m.event.start, m.event.precision) : '' })),
      more: g.members.length > GROUP_LIST ? label(`還有 ${g.members.length - GROUP_LIST} 個`, `${g.members.length - GROUP_LIST} more`) : null,
      hint: label('點一下放大到能逐一顯示的尺度', 'Click to zoom in to where each one shows'),
      left: Math.max(4, r.left),
      top: r.bottom + 6,
    }
  }
  const h = hovered.value
  if (!h || drag.value?.moved || !(h.item.nameHidden || h.item.compact)) return null
  const { id, start, end, precision, title } = h.item.event.event
  const chip = root.value?.querySelector<HTMLElement>(`[data-event-id="${id}"]`)
  if (!chip) return null
  const r = chip.getBoundingClientRect()
  const length = start && end ? elapsedText(start, end, ruleset.value, precision) : null
  return { title, length: length && label(...length), list: [], more: null, hint: null, left: Math.max(4, r.left), top: r.bottom + 6 }
})

/** How many members a group's tooltip lists before it says how many more. */
const GROUP_LIST = 8
const hoveredGroup = ref<PlacedGroup | null>(null)
const SCALE_OF: Record<Precision, Scale> = { hour: 'hour', day: 'day', month: 'month', year: 'year' }
/** Groups near the view; one far away is not drawn, so no length nears the engine's limit. */
function shownGroups(lane: LaneLayout): PlacedGroup[] {
  const { from, pxPerYear: px } = layout.value
  const lo = (windowStart.value - from) * px - 2 * Math.max(viewportPx.value, 1000)
  const hi = (windowStart.value - from) * px + viewportPx.value + 2 * Math.max(viewportPx.value, 1000)
  return lane.groups.filter((g) => g.x + g.extent >= lo && g.x <= hi)
}
const groupWidth = (g: PlacedGroup) => (timelineLayout.grouping === 'chip' ? g.extent : g.width)
const groupSelected = (g: PlacedGroup) => g.members.some((m) => m.event.id === props.selectedId)
/**
 * With a linked event selected: it and the events it links to. Every other event fades and its links come to the
 * top. Null when nothing is selected or the selection has no links, so nothing fades.
 */
const linkFocus = computed<Set<string> | null>(() => {
  const id = props.selectedId
  if (!id) return null
  const ids = new Set<string>()
  // The link previewed in the Links tab counts, so its other event stands out.
  for (const link of links.preview ? [...links.links, links.preview] : links.links) {
    if (link.aEntryId === id) ids.add(link.bEntryId)
    else if (link.bEntryId === id) ids.add(link.aEntryId)
  }
  return ids.size === 0 ? null : ids.add(id)
})
const faded = (id: string) => linkFocus.value !== null && !linkFocus.value.has(id)
/**
 * Opens a group where its events show one by one: at their own scale, from its first event, to be read
 * rightwards, since the whole run may be wider than the view there.
 */
function openGroup(g: PlacedGroup) {
  const next = SCALE_OF[g.level]
  const first = ordinal(g.members[0]!.event.start!, ruleset.value)
  hoveredGroup.value = null
  scale.value = next
  void nextTick(() => emit('update:viewStart', clampStart(first - 40 / (pxPerYear(next, ruleset.value) * zoom.value), limitSpan(viewportPx.value / (pxPerYear(next, ruleset.value) * zoom.value)))))
}

/** A bar that starts left of the view moves its title in to the view's edge, as far as the bar still has room for it. */
function titleInset(item: PlacedEvent): string | undefined {
  if (!item.event.event.end || item.compact || !item.inside || cardOf(item)) return undefined
  const viewLeft = (windowStart.value - layout.value.from) * layout.value.pxPerYear
  const { left, width } = drawn(item)
  const inset = Math.min(viewLeft - left, width - 80)
  return inset > 0 ? `${inset + 10}px` : undefined
}
const unscheduledAll = computed(() => props.events.filter((e) => e.event.start === null))
const unscheduled = computed(() => sortEvents(unscheduledAll.value, props.sort))
/** Why the same-lane arrows are off, or '' when the selection on this calendar leaves them to the neighbours. */
const laneNavHint = computed(() => {
  if (!props.hasSelection) return ''
  if (props.events.some((e) => e.event.id === props.selectedId)) return ''
  return labelNow('先選取此曆法的一個事件', 'Select an event in this calendar first')
})
/** With nothing selected the skip buttons go to the nearest event off screen in their direction, on any lane. */
const edgeNeighbors = computed<LaneNeighbors>(() => {
  const lo = windowStart.value
  const hi = lo + axisSpan.value.viewYears
  let previous: { item: EffectiveEvent; at: number } | null = null
  let next: { item: EffectiveEvent; at: number } | null = null
  for (const item of props.events) {
    const start = item.event.start
    const key = laneKeyOf(item.event.laneId, props.lanes)
    // A lane locked closed shows none of its events, so the buttons skip them as they skip hidden lanes.
    if (start === null || props.hiddenLanes.includes(key) || locks.value[`${props.ruleset.id}:${key}`] === 'closed') continue
    const first = ordinal(start, ruleset.value)
    const last = item.event.end ? ordinal(endEdge(item.event.end, item.event.precision, ruleset.value), ruleset.value) : first
    if (last < lo && (!previous || first > previous.at)) previous = { item, at: first }
    if (first > hi && (!next || first < next.at)) next = { item, at: first }
  }
  return { previous: previous?.item ?? null, next: next?.item ?? null }
})
const nav = computed(() => (props.hasSelection ? props.neighbors : edgeNeighbors.value))
const navLabels = computed(() =>
  props.hasSelection
    ? { previous: label('上一個同軌事件', 'Previous event on this lane'), next: label('下一個同軌事件', 'Next event on this lane') }
    : { previous: label('畫面左側最近的事件', 'Nearest event off screen to the left'), next: label('畫面右側最近的事件', 'Nearest event off screen to the right') },
)
const visibleLanes = computed(() => {
  const rails = [...layout.value.lanes]
  if (!rails.some((lane) => lane.laneId === null)) rails.push(emptyLane(null, timelineLayout.rowPitch))
  return rails.filter((lane) => !props.hiddenLanes.includes(laneKeyOf(lane.laneId, props.lanes)))
})

const {
  drag,
  dragClickSuppressed,
  dragPreview,
  dragTip,
  draftDrag,
  isDragging,
  isDragTarget,
  onEventDown,
  onGhostDown,
  onDragMove,
  onDragUp,
  onDragCancel,
} = useDragController({
  events,
  draft: toRef(props, 'draft'),
  commitDraft,
  lanes,
  layout,
  scale,
  zoom,
  ruleset,
  viewStart,
  viewportEl,
  mainEl: root,
  laneIsGroup,
  waitIfSaving,
  formBlocks,
  saveIssue,
  commitSpan,
})
// Motion. The view slides to a new place and lanes fold and unfold in height, so it shows where things went.
const SLIDE_MS = 260
/** How long a skip button marks the event it brought into view. */
const FOUND_MS = 1200
/** How far left of the view a tick label may start and still count as in view. */
const LABEL_EDGE_PX = 4
const FOLD_MS = 220
/** Even in and out, so a fold is seen shrinking rather than snapping shut. */
const EASE_FOLD = 'cubic-bezier(0.4, 0, 0.2, 1)'
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** The events whose link dots are out, and how far each has slid: the dots, their lines and names move as one. */
const dotsOut = ref<string[]>([])
const slides = useDotSlide(() => dotsOut.value, () => settings.timelineMotion && !reducedMotion())
/** True for a moment while a choice reveals an event, whose scroll target must be measured on the final heights. */
let still = false
const moving = () => settings.timelineMotion && !reducedMotion() && !still && !dragging.value
const keyMotion = useKeyMotion({ events: computed(() => props.events), ruleset, moving })

/** The px the tracks are still shifted from where the view now is, eased to 0. A new move adds to it, so a slide can be cut short. */
const slide = ref(0)
let slideFrom = 0
let slideAt = 0
let slideFrame = 0
function slideStep(now: number) {
  const t = Math.min(1, (now - slideAt) / SLIDE_MS)
  slide.value = slideFrom * (1 - t) ** 3
  slideFrame = t < 1 ? requestAnimationFrame(slideStep) : 0
}
watch([windowStart, () => layout.value.pxPerYear], ([start, px], [before, pxBefore]) => {
  if (px !== pxBefore || busy.value || !moving() || typeof requestAnimationFrame !== 'function') {
    cancelAnimationFrame(slideFrame)
    slide.value = 0
    return
  }
  const cap = viewportPx.value * SLIDE_SHARE
  slideFrom = Math.max(-cap, Math.min(cap, slide.value + (start - before) * px))
  // Shifted at once, in the same render as the new view, so the content never jumps before it slides.
  slide.value = slideFrom
  slideAt = performance.now()
  cancelAnimationFrame(slideFrame)
  slideFrame = requestAnimationFrame(slideStep)
})
onBeforeUnmount(() => cancelAnimationFrame(slideFrame))

/** Grows a lane or block from no height to its own; the folded note fades out in the same cell meanwhile. */
function growIn(el: Element, done: () => void) {
  const box = el as HTMLElement
  if (!moving() || typeof box.animate !== 'function') return done()
  const run = box.animate([{ height: '0px', opacity: 0 }, { height: `${box.offsetHeight}px`, opacity: 1 }], { duration: FOLD_MS, easing: EASE_FOLD })
  run.onfinish = done
  run.oncancel = done
}
function shrinkOut(el: Element, done: () => void) {
  const box = el as HTMLElement
  if (!moving() || typeof box.animate !== 'function') return done()
  const run = box.animate([{ height: `${box.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: FOLD_MS, easing: EASE_FOLD })
  run.onfinish = done
  run.oncancel = done
}

// Folding. A manual choice beats the automatic one until the scale changes.
const BLOCK_FOLD = '\0block'
const manualFold = ref(new Map<string, boolean>())
watch(scale, () => (manualFold.value = new Map()))
// The automatic rule reads the view 200 ms after the last pan, and holds still while something is dragged, so rows never jump under the pointer.
const settledStart = ref(windowStart.value)
let settleTimer: ReturnType<typeof setTimeout> | undefined
const busy = computed(() => gesture.value !== null || chipDrag.value !== null || !!drag.value)
let measured = false
watch([windowStart, busy, viewportPx], () => {
  clearTimeout(settleTimer)
  if (!measured && viewportPx.value > 0) {
    measured = true
    settledStart.value = windowStart.value
    return
  }
  if (busy.value) return
  settleTimer = setTimeout(() => (settledStart.value = windowStart.value), 200)
})
onBeforeUnmount(() => clearTimeout(settleTimer))

/**
 * The strip a lane looks at, in px of the track: the view and the set units on each side. Without events there it
 * folds; with some it makes room for their rows. It covers both the settled and the live view, so a lane opens and
 * grows at once while the view moves, and folds or shrinks only once it settles.
 */
function nearBounds() {
  const perYear = layout.value.pxPerYear
  const reach = timelineLayout.laneUnits * (perYear / ticksPerYearOn(scale.value, ruleset.value))
  const settled = (settledStart.value - layout.value.from) * perYear
  const live = (windowStart.value - layout.value.from) * perYear
  return { left: Math.min(settled, live) - reach, right: Math.max(settled, live) + viewportPx.value + reach }
}
const inReach = (item: PlacedEvent, bounds: { left: number; right: number }) => item.x + item.width >= bounds.left && item.x <= bounds.right
const hasNearEvent = (lane: LaneLayout): boolean => lane.items.some((item) => inReach(item, nearBounds()))

/** Rows the lane needs for the events near the view, so the lane is no taller than they are. Unmeasured or dragged lanes keep their full height. */
function shownHeight(lane: LaneLayout): number {
  if (viewportPx.value === 0 || dragging.value || lane.items.length === 0) return lane.height
  const bounds = nearBounds()
  const rows = Math.max(0, ...lane.items.filter((item) => inReach(item, bounds) || item.event.event.id === props.selectedId).map((item) => item.row)) + 1
  return Math.min(lane.height, rows * Math.max(RANGE_BLOCK_PX, timelineLayout.rowPitch))
}

/** A lane with events but none near folds itself. The lane of the selection or the open draft never does. */
function autoFolded(lane: LaneLayout): boolean {
  if (viewportPx.value === 0 || lane.items.length === 0 || hasNearEvent(lane)) return false
  if (lane.items.some((item) => item.event.event.id === props.selectedId)) return false
  return laneKeyOf(props.draft?.laneId ?? null, props.lanes) !== laneKeyOf(lane.laneId, props.lanes) || props.draft === null
}
// While something is dragged, every lane opens so it can be a drop target.
const dragging = computed(() => chipDrag.value?.moved === true || drag.value?.moved === true)
const laneFolded = (lane: LaneLayout): boolean => {
  if (dragging.value) return false
  const lock = locks.value[laneLockKey(lane)]
  return lock ? lock === 'closed' : (manualFold.value.get(laneKeyOf(lane.laneId, props.lanes)) ?? autoFolded(lane))
}
const blockFolded = computed(
  () =>
    (locks.value[blockLockKey.value] ? locks.value[blockLockKey.value] === 'closed' : undefined) ??
    manualFold.value.get(BLOCK_FOLD) ??
    // A calendar folds itself only with no lanes and no events of its own. Otherwise only its lanes fold, so its
    // name, arrows and axis stay to move the view with.
    (props.calendarName !== null && props.draft === null && props.lanes.length === 0 && props.events.length === 0),
)
// Locks: middle click keeps the current fold state over scale changes and restarts; the right-click menu picks one.
// They are kept per project or group, keyed by calendar and lane, since every calendar has its own "No lane".
const scope = computed(() => useSessionStore().info?.id ?? '')
const locks = ref<Record<string, FoldLock>>({})
watch(scope, (id) => (locks.value = id ? readFoldLocks(id) : {}), { immediate: true })
const laneLockKey = (lane: LaneLayout) => `${props.ruleset.id}:${laneKeyOf(lane.laneId, props.lanes)}`
const blockLockKey = computed(() => `${props.ruleset.id}:block`)
function setLock(key: string, lock: FoldLock | null) {
  const next = { ...locks.value }
  if (lock) next[key] = lock
  else delete next[key]
  locks.value = next
  if (scope.value) writeFoldLocks(scope.value, next)
}
/**
 * Middle press: a locked control unlocks, an unlocked one keeps the state it shows now. It acts on the press, since
 * some engines report the release as a left button and follow it with a click, which must not fold the lane too.
 */
let middleAt = -Infinity
function onFoldAux(event: MouseEvent, key: string, folded: boolean) {
  if (event.button !== 1) return
  middleAt = performance.now()
  setLock(key, locks.value[key] ? null : folded ? 'closed' : 'open')
}
const afterMiddle = () => performance.now() - middleAt < 400
const menuItem = useMenuItem()
const foldMenu = ref<{ x: number; y: number; key: string; returnTo: HTMLElement } | null>(null)
function openFoldMenu(event: MouseEvent | KeyboardEvent, key: string) {
  event.preventDefault()
  const target = event.currentTarget as HTMLElement
  const box = target.getBoundingClientRect()
  const at = event instanceof MouseEvent && event.clientX ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom }
  foldMenu.value = { ...at, key, returnTo: target }
}
function onFoldKey(event: KeyboardEvent, key: string) {
  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) openFoldMenu(event, key)
}
const foldMenuRows = computed<MenuRow[]>(() => {
  const open = foldMenu.value
  if (!open) return []
  const lock = locks.value[open.key] ?? null
  const item = (id: MenuItem['id'], value: FoldLock | null) => menuItem(id, () => setLock(open.key, value), { checked: lock === value })
  return [item('foldAuto', null), item('foldOpen', 'open'), item('foldClosed', 'closed')]
})
function onFoldMenuSelect(item: MenuItem) {
  const open = foldMenu.value
  foldMenu.value = null
  void item.run()
  if (open?.returnTo.isConnected) open.returnTo.focus()
}
function onFoldMenuDismiss(returnFocus: boolean) {
  const returnTo = foldMenu.value?.returnTo
  foldMenu.value = null
  if (returnFocus && returnTo?.isConnected) void nextTick(() => returnTo.focus())
}
const lockedSuffix = (key: string) => (locks.value[key] ? label('（已鎖定）', ' (locked)') : '')

// A click on a locked button turns it the other way and keeps it locked there.
function toggleLane(lane: LaneLayout) {
  if (afterMiddle()) return
  const key = laneLockKey(lane)
  if (locks.value[key]) return setLock(key, laneFolded(lane) ? 'open' : 'closed')
  manualFold.value.set(laneKeyOf(lane.laneId, props.lanes), !laneFolded(lane))
}
function toggleBlock() {
  if (afterMiddle()) return
  if (locks.value[blockLockKey.value]) return setLock(blockLockKey.value, blockFolded.value ? 'open' : 'closed')
  manualFold.value.set(BLOCK_FOLD, !blockFolded.value)
}
// Choosing an event opens whatever holds it.
watch(
  () => props.selectedId,
  (id) => {
    const found = props.events.find((e) => e.event.id === id)
    if (!found) return
    still = true
    void nextTick(() => requestAnimationFrame?.(() => (still = false)))
    manualFold.value.delete(laneKeyOf(found.event.laneId, props.lanes))
    manualFold.value.delete(BLOCK_FOLD)
  },
)

const ghost = computed(() => {
  const g = gesture.value
  if (!g?.moved) return null
  const unit = createSnapScale(scale.value, g.keepScale)
  const range = rangeOf(positionAt(g.x0), positionAt(g.x1), unit, ruleset.value)
  if (range.units === 0) return null
  return {
    laneId: g.laneId,
    left: (ordinal(range.start, ruleset.value) - layout.value.from) * layout.value.pxPerYear,
    width: (range.units * layout.value.pxPerYear) / ticksPerYearOn(unit, ruleset.value),
    units: range.units,
    unit,
  }
})

/** A create gesture or a draft ghost drag. Its block takes the dragging state, so no text gets selected. */
const gestureActive = computed(() => gesture.value !== null || drag.value?.eventId === DRAFT_ID)

/** The draft as the ghost shows it: where a drag of the ghost would leave its dates, else the form's own. */
const shownDraft = computed<EventDraft | null>(() => {
  const dragged = draftDrag.value
  return props.draft && dragged
    ? { ...props.draft, start: dateDraft(dragged.span.start), end: dateDraft(dragged.span.end), precision: dragged.precision }
    : props.draft
})

/** The open draft, drawn on its lane. Null unless its calendar is this block's. */
const draftGhost = computed(() =>
  shownDraft.value && shownDraft.value.rulesetId === props.ruleset.id
    ? ghostSpan(
        shownDraft.value,
        props.lanes,
        scale.value,
        zoom.value,
        windowStart.value,
        axisSpan.value.viewYears,
        props.events.filter((e) => e.event.id !== props.editingId),
        props.ruleset,
        timelineLayout.rowPitch,
        layoutStyle.value,
      )
    : null,
)
/** A lane's height, grown to the draft's rail when the draft packs onto it. */
function railHeight(lane: LaneLayout): number {
  return draftGhost.value?.laneId === lane.laneId ? draftGhost.value.height : shownHeight(lane)
}

const draftTitle = computed(() => props.draft?.title.trim() || label('新事件', 'New event'))

/** Writes a dragged span into the open draft in place, as the form's pickers do. The form saves it. */
function commitDraft(span: Span, precision: Precision) {
  const draft = props.draft
  if (!draft) return
  Object.assign(draft.start, dateDraft(span.start))
  Object.assign(draft.end, dateDraft(span.end))
  // The snap unit's precision, which the span's end is stored in.
  draft.precision = precision
}

/** The preview's midpoint in years: a point's time, a range's middle. Null while the draft has no valid date. */
const draftMid = computed(() => {
  if (!draftGhost.value || !props.draft) return null
  const { start, end, precision } = toInput(props.draft, props.draft.rulesetId)
  if (!start) return null
  const from = ordinal(start, ruleset.value)
  return end ? (from + ordinal(endEdge(end, precision, ruleset.value), ruleset.value)) / 2 : from
})
watch(draftMid, (mid) => {
  if (mid === null || !props.centreDraft) return
  emit('update:viewStart', clampStart(mid - axisSpan.value.viewYears / 2, axisSpan.value))
  revealLane(props.draft?.laneId ?? null)
})

/** The move preview keeps the row its event holds in this lane. An event dragged from another lane starts on row 0. */
function previewTop(lane: LaneLayout): number {
  const placed = lane.items.find((item) => item.event.event.id === drag.value?.eventId)
  return lane.rowTops[placed?.row ?? 0]! + 4
}

/** The move preview, in its event's own shape at the dragged dates: its core, its name inside it or in a tag beside it. */
const moveShape = computed(() => {
  const p = dragPreview.value
  if (!p) return null
  const { span, precision } = p.result
  const shape = measure({ ...p.event, event: { ...p.event.event, start: span.start, end: span.end, precision } }, layout.value.from, layout.value.pxPerYear, ruleset.value, design.value)
  return { left: shape.x, width: previewWidth(shape.width, shape.extent), inside: shape.inside, point: span.end === null }
})
/** A preview's box: its core, or in the card design its card, which holds the name. */
function previewWidth(core: number, extent: number): number {
  return design.value === 'card' ? Math.max(core, extent) : core
}

/** While an event is edited, its ghost stands in for the chip, so the chip dims. */
function isShadowed(id: string): boolean {
  return draftGhost.value !== null && props.editingId === id
}

function laneAppearanceOf(laneId: string | null): LaneAppearance {
  const lane = props.lanes.find((candidate) => candidate.id === laneId)
  return lane ? { origin: lane.origin, shape: lane.shape, color: lane.color } : { origin: 'none', shape: 'circle', color: null }
}

function laneIsGroup(laneId: string | null): boolean {
  return laneId !== null && props.lanes.find((lane) => lane.id === laneId)?.origin === 'group'
}

function laneName(laneId: string | null): string {
  if (laneId === null) return label('未分軌', 'No lane')
  return props.lanes.find((lane) => lane.id === laneId)?.name ?? ''
}

/** The event under the pointer or focus. Its start and end get dashed guides in its own lane. */
const hovered = ref<{ laneId: string | null; item: PlacedEvent } | null>(null)
/** The event under the pointer. Only it puts out link dots: keyboard focus links in the Links tab. */
const pointerOn = ref<string | null>(null)
/** The link a link drag would remove on release: hidden while the drag shows that. */
const removingLink = ref<string | null>(null)

// The guides run from the axis down to the hovered lane, so a lane further down still shows them at the top.
function guidesReach(laneId: string | null): boolean {
  if (!hovered.value) return false
  const order = visibleLanes.value.map((l) => l.laneId)
  return order.indexOf(laneId) <= order.indexOf(hovered.value.laneId)
}

function originOfItem(item: EffectiveEvent) {
  return originOf(item.source, props.projectScope)
}

function positionAt(x: number): number {
  return layout.value.from + x / layout.value.pxPerYear
}

/** Moves the window by scale units. */
function scrollBy(units: number) {
  emit('update:viewStart', stepStart(windowStart.value, units, scale.value, axisSpan.value, ruleset.value))
}

/** Shift+wheel pans the view sideways. Engines differ on whether Shift turns deltaY into deltaX, so either counts. */
function onWheel(event: WheelEvent) {
  if (!event.shiftKey) return
  const delta = event.deltaX || event.deltaY
  if (!delta) return
  event.preventDefault()
  const px = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportPx.value : 1)
  const start = clampStart(windowStart.value + px / layout.value.pxPerYear, axisSpan.value)
  if (start !== windowStart.value) emit('update:viewStart', start)
}

function canScrollBy(units: number): boolean {
  return stepStart(windowStart.value, units, scale.value, axisSpan.value, ruleset.value) !== windowStart.value
}

/** Scrolls the window so a scheduled event sits near its centre. Unscheduled events have no place on the axis. */
function revealEvent(item: EffectiveEvent) {
  if (item.event.start === null) return
  const target = ordinal(item.event.start, ruleset.value) - axisSpan.value.viewYears / 2
  scrollBy(Math.round((target - windowStart.value) * ticksPerYearOn(scale.value, ruleset.value)))
}

/** Scrolls the lane row into view if it is off-screen. */
function revealLane(laneId: string | null) {
  void nextTick(() => {
    const main = props.scroller
    const row = main?.querySelector<HTMLElement>(`[data-lane-key="${laneKeyOf(laneId, props.lanes)}"]`)
    if (!main || !row) return
    const box = main.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    if (r.top >= box.top && r.bottom <= box.bottom) return
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const top = main.scrollTop + (r.top < box.top ? r.top - box.top : r.bottom - box.bottom)
    main.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' })
  })
}

/**
 * The skip buttons. With a selection they step to the next event on its lane and select it, so the side panel
 * stays open. With none they only bring the nearest event off screen into view and mark it, and open no panel.
 */
const found = ref<string | null>(null)
let foundTimer = 0
function pick(item: EffectiveEvent) {
  revealEvent(item)
  if (props.hasSelection) {
    emit('select', item)
    return
  }
  revealLane(item.event.laneId)
  found.value = item.event.id
  window.clearTimeout(foundTimer)
  foundTimer = window.setTimeout(() => (found.value = null), FOUND_MS)
}
onBeforeUnmount(() => window.clearTimeout(foundTimer))

/** The axis row's height, which the sticky lane names stay under. */
const axisRow = ref<HTMLElement | null>(null)
const axisHeight = ref(0)
let axisObserver: ResizeObserver | null = null
watch(axisRow, (el) => {
  axisObserver?.disconnect()
  axisObserver = null
  if (!el) return
  axisHeight.value = el.offsetHeight
  if (typeof ResizeObserver === 'undefined') return
  axisObserver = new ResizeObserver(() => (axisHeight.value = el.offsetHeight))
  axisObserver.observe(el)
})
onBeforeUnmount(() => axisObserver?.disconnect())

let viewportObserver: ResizeObserver | null = null
watch(viewportEl, (el) => {
  viewportObserver?.disconnect()
  viewportObserver = null
  if (!el) return
  viewportPx.value = el.clientWidth
  if (typeof ResizeObserver === 'undefined') return
  viewportObserver = new ResizeObserver(() => {
    viewportPx.value = el.clientWidth
  })
  viewportObserver.observe(el)
})
onBeforeUnmount(() => viewportObserver?.disconnect())

function hintFor(units: number, unit: Scale): string {
  const [zh, en] = unitName(unit)
  return label(`${units} ${zh}`, `${units} ${en}`)
}

function keepsScale(flags: ModifierState): boolean {
  return isKeybindHeld(useKeybindsStore().bindings[TIMELINE_CREATE_KEEP_SCALE].primary, flags)
}

function onTrackDown(event: PointerEvent, laneId: string | null) {
  // A press on an event or a merged group is its own; only empty track starts a new event.
  if (event.button !== 0 || laneIsGroup(laneId) || (event.target as HTMLElement).closest('.tlv__ev, .tlv__group')) return
  event.preventDefault()
  window.getSelection()?.removeAllRanges()
  const track = event.currentTarget as HTMLElement
  const left = track.getBoundingClientRect().left
  gesture.value = { laneId, left, x0: event.clientX - left, x1: event.clientX - left, moved: false, keepScale: keepsScale(event) }
  track.setPointerCapture(event.pointerId)
}

function onTrackMove(event: PointerEvent) {
  const g = gesture.value
  if (!g) return
  g.x1 = event.clientX - g.left
  g.keepScale = keepsScale(event)
  if (Math.abs(g.x1 - g.x0) > DRAG_THRESHOLD_PX) g.moved = true
}

function onTrackUp(event: PointerEvent) {
  const g = gesture.value
  gesture.value = null
  if (!g) return
  const unit = g.moved ? createSnapScale(scale.value, keepsScale(event)) : scale.value
  const range = rangeOf(positionAt(g.x0), positionAt(g.moved ? g.x1 : g.x0), unit, ruleset.value)
  const precision = precisionOf(unit)
  // The gesture covers whole units up to the pointer's; the stored end is the last of them. A click covers the clicked
  // unit: its end is its start, which includes that whole unit, except that an hour end is an instant, so it is the next hour.
  const last = !g.moved
    ? precision === 'hour' ? dateAtIndex(indexAt(range.start, 'hour', ruleset.value) + 1, 'hour', ruleset.value) : range.start
    : range.end && truncateTo(lastIncluded(range.end, precision, ruleset.value), precision)
  emit('create', range.start, last, g.laneId, unit)
}

function onChipDown(event: PointerEvent, item: EffectiveEvent) {
  chipDragged.value = false
  if (event.button !== 0) return
  chipDrag.value = { item, x: event.clientX, y: event.clientY, moved: false }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onChipMove(event: PointerEvent) {
  const d = chipDrag.value
  if (!d) return
  if (Math.hypot(event.clientX - d.x, event.clientY - d.y) > DRAG_THRESHOLD_PX) {
    d.moved = true
    chipDragged.value = true
  }
}

function onChipUp(event: PointerEvent) {
  const d = chipDrag.value
  chipDrag.value = null
  if (d?.moved) dropOnTrack(d.item, event.clientX, event.clientY)
}

function onChipClick(item: EffectiveEvent) {
  if (chipDragged.value) {
    chipDragged.value = false
    return
  }
  emit('select', item)
}

/** Emits a schedule for an unscheduled event on the lane and position under the pointer. Group lanes refuse. */
function dropOnTrack(item: EffectiveEvent, clientX: number, clientY: number) {
  const hit = Array.from((props.scroller ?? root.value)?.querySelectorAll<HTMLElement>('[data-lane-key]') ?? []).find((track) => {
    const r = track.getBoundingClientRect()
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
  })
  if (!hit) return
  const laneId = hit.dataset.laneKey === NO_LANE ? null : (hit.dataset.laneKey ?? null)
  if (laneIsGroup(laneId)) {
    toast.push(labelNow('群組軌道唯讀', 'Group lanes are read-only'), 'error')
    return
  }
  const start = scheduleDate(positionAt(clientX - hit.getBoundingClientRect().left), scale.value, ruleset.value)
  emit('schedule', item, start, laneId)
}

function onEventClick(item: EffectiveEvent) {
  if (dragClickSuppressed.value) {
    dragClickSuppressed.value = false
    return
  }
  emit('select', item)
}

const { onEventKey } = useKeyboardMove({
  lanes: computed(() => props.allLanes ?? props.lanes),
  hiddenLanes,
  mainEl: root,
  scale,
  commitSpan,
  ruleset,
  onStep: (item, action) => keyMotion.arm(item, action),
  onStepFailed: () => keyMotion.disarm(),
})

/** The edge a run of keyboard steps moved, drawn between where it was and where it is, with the step count. */
const keyMark = computed(() => {
  const m = keyMotion.mark.value
  if (!m || m.from === m.to) return null
  const lane = layout.value.lanes.find((candidate) => candidate.items.some((item) => item.event.event.id === m.id))
  const item = lane?.items.find((candidate) => candidate.event.event.id === m.id)
  if (!lane || !item) return null
  const { from, pxPerYear: px } = layout.value
  const a = (Math.min(m.from, m.to) - from) * px
  const b = (Math.max(m.from, m.to) - from) * px
  const [zh, en] = deltaText(m.units, scale.value)
  return {
    laneId: lane.laneId,
    serial: m.serial,
    // The label sits on the side away from the bar: left of a moved start, right of a moved end.
    side: m.kind === 'move' ? 'start' : 'end',
    style: { left: `${a}px`, width: `${Math.max(1, b - a)}px`, top: `${lane.rowTops[item.row]! + 4}px` },
    text: label(zh, en),
  }
})

defineExpose({ reveal: revealEvent, dragging: computed(() => !!drag.value?.moved) })
</script>

<template>
  <div
    ref="root"
    :class="[`tlv--fill-${timelineLayout.coreFill}`, { 'tlv--dragging': gestureActive, 'tlv--still': !settings.timelineMotion, 'tlv--deep': timelineLayout.deepTint }]"
  >
    <Teleport to="body">
      <div v-if="tip" class="tlv__tip" role="tooltip" :style="{ left: `${tip.left}px`, top: `${tip.top}px` }">
        <strong>{{ tip.title }}</strong>
        <span v-if="tip.length">{{ tip.length }}</span>
        <ul v-if="tip.list.length" class="tlv__tip-list">
          <li v-for="m in tip.list" :key="m.id">{{ m.name }}<span>{{ m.when }}</span></li>
        </ul>
        <span v-if="tip.more">{{ tip.more }}</span>
        <span v-if="tip.hint" class="tlv__tip-hint">{{ tip.hint }}</span>
      </div>
    </Teleport>
    <Transition :css="false" mode="out-in" @enter="growIn" @leave="shrinkOut">
    <div v-if="timeline && !blockFolded" key="open" class="nl-glass nl-glass--panel tlv__scroll" @wheel="onWheel" :style="{ '--tlv-axis-h': `${axisHeight}px`, '--tlv-inset': `${rowInset(timelineLayout.rowPitch)}px` }">
      <div ref="axisRow" class="tlv__row tlv__row--axis">
        <div class="tlv__axis-head">
          <div class="tlv__head-name">
            <button
              v-if="calendarName"
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost tlv__fold"
              aria-expanded="true"
              :aria-label="label(`折疊 ${calendarName}`, `Fold ${calendarName}`) + lockedSuffix(blockLockKey)"
              @click="toggleBlock"
              @mousedown.middle.prevent="onFoldAux($event, blockLockKey, false)"
              @contextmenu="openFoldMenu($event, blockLockKey)"
              @keydown="onFoldKey($event, blockLockKey)"
            ><Lock v-if="locks[blockLockKey]" :size="12" class="tlv__lock" aria-hidden="true" /><ChevronRight v-else :size="12" class="tlv__chev is-open" aria-hidden="true" /></button>
            <p v-if="calendarName" class="tlv__calendar">{{ calendarName }}</p>
          </div>
          <div class="tlv__head-nav">
            <div class="tlv__nav">
              <button
                type="button"
                class="nl-btn nl-btn--xs nl-btn--ghost"
                :disabled="!nav.previous"
                :aria-label="navLabels.previous"
                :title="laneNavHint || navLabels.previous"
                @click="nav.previous && pick(nav.previous)"
              ><SkipBack :size="12" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--xs nl-btn--ghost"
                :disabled="!canScrollBy(-1)"
                :aria-label="label(`往前 1 ${unitName(scale)[0]}`, `Back 1 ${unitName(scale)[1]}`)"
                @click="scrollBy(-1)"
              ><ChevronLeft :size="12" aria-hidden="true" /></button>
            </div>
            <div class="tlv__nav">
              <button
                type="button"
                class="nl-btn nl-btn--xs nl-btn--ghost"
                :disabled="!canScrollBy(1)"
                :aria-label="label(`往後 1 ${unitName(scale)[0]}`, `Forward 1 ${unitName(scale)[1]}`)"
                @click="scrollBy(1)"
              ><ChevronRight :size="12" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--xs nl-btn--ghost"
                :disabled="!nav.next"
                :aria-label="navLabels.next"
                :title="laneNavHint || navLabels.next"
                @click="nav.next && pick(nav.next)"
              ><SkipForward :size="12" aria-hidden="true" /></button>
            </div>
          </div>
        </div>
        <div class="tlv__name" aria-hidden="true" />
        <div ref="viewportEl" class="tlv__viewport">
          <div class="tlv__track tlv__track--axis" :style="{ width: `${layout.width}px`, transform: trackTransform }">
            <TimelineGuides v-if="hovered" :item="hovered.item" :marker-px="POINT_PX" :times="false" />
            <span
              v-for="t in visibleTicks"
              :key="t.label"
              class="tlv__tick"
              :style="{ left: tickLeft(t.position) }"
            >{{ t.shown }}</span>
          </div>
        </div>
    </div>

      <div v-for="lane in visibleLanes" :key="lane.laneId ?? 'none'" class="tlv__row" :class="{ 'tlv__row--folded': laneFolded(lane) }">
        <div class="tlv__name">
          <button
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost tlv__fold"
            :aria-expanded="!laneFolded(lane)"
            :aria-label="(laneFolded(lane) ? label(`展開 ${laneName(lane.laneId)}`, `Expand ${laneName(lane.laneId)}`) : label(`折疊 ${laneName(lane.laneId)}`, `Fold ${laneName(lane.laneId)}`)) + lockedSuffix(laneLockKey(lane))"
            @click="toggleLane(lane)"
            @mousedown.middle.prevent="onFoldAux($event, laneLockKey(lane), laneFolded(lane))"
            @contextmenu="openFoldMenu($event, laneLockKey(lane))"
            @keydown="onFoldKey($event, laneLockKey(lane))"
          ><Lock v-if="locks[laneLockKey(lane)]" :size="12" class="tlv__lock" aria-hidden="true" /><ChevronRight v-else :size="12" class="tlv__chev" :class="{ 'is-open': !laneFolded(lane) }" aria-hidden="true" /></button>
          <span class="tlv__lane" @pointerenter="nameRun = lane.laneId ?? ''" @pointerleave="nameRun = null">
            <LaneMark :lane="laneAppearanceOf(lane.laneId)" />
            <MarqueeText class="tlv__lane-text" :run="nameRun === (lane.laneId ?? '')">{{ laneName(lane.laneId) }}</MarqueeText>
            <span v-if="laneIsGroup(lane.laneId)" class="tlv__origin"><TimelineOrigin origin="inherited" /></span>
          </span>
        </div>
        <Transition :css="false" @enter="growIn" @leave="shrinkOut">
        <p v-if="laneFolded(lane)" key="folded" class="tlv__folded tlv__cell">{{ lane.items.length ? label(`已折疊 · ${lane.items.length} 個事件`, `Folded · ${lane.items.length} events`) : label('沒有事件', 'No events') }}</p>
        <div v-else key="open" class="tlv__viewport tlv__cell">
          <div
            class="tlv__track"
            :data-lane-key="laneKeyOf(lane.laneId, lanes)"
            :class="{ 'tlv__track--target': isDragTarget(lane.laneId) }"
            :style="{ width: `${layout.width}px`, height: `${railHeight(lane) + 8}px`, transform: trackTransform }"
            @pointerdown="onTrackDown($event, lane.laneId)"
            @pointermove="onTrackMove"
            @pointerup="onTrackUp"
            @pointercancel="gesture = null"
          >
            <span v-for="t in gridTicks" :key="t.label" class="tlv__line" :style="{ left: tickLeft(t.position) }" aria-hidden="true" />
            <div
              v-if="ghost && ghost.laneId === lane.laneId"
              class="tlv__ghost"
              :style="{ left: `${ghost.left}px`, width: `${ghost.width}px`, top: `${lane.rowTops[0]! + 4}px` }"
            ><span class="tlv__hint">{{ hintFor(ghost.units, ghost.unit) }}</span></div>
            <div
              v-if="dragPreview && moveShape && dragPreview.result.laneId === lane.laneId"
              class="tlv__ghost tlv__ghost--move"
              :class="{ 'tlv__ghost--invalid': dragPreview.issue, 'tlv__ghost--point': moveShape.point }"
              :style="{ left: `${moveShape.left}px`, width: `${moveShape.width}px`, top: `${previewTop(lane)}px` }"
            >
              <span v-if="moveShape.inside" class="tlv__ghost-title">{{ dragPreview.title }}</span>
              <span v-else class="tlv__tag"><span class="tlv__ghost-title">{{ dragPreview.title }}</span></span>
            </div>
            <TimelineGuides v-if="guidesReach(lane.laneId)" :item="hovered!.item" :marker-px="POINT_PX" :times="hovered!.laneId === lane.laneId" />
            <span
              v-if="keyMark && keyMark.laneId === lane.laneId"
              :key="keyMark.serial"
              class="tlv__delta"
              :class="`tlv__delta--${keyMark.side}`"
              :style="keyMark.style"
              aria-hidden="true"
            ><span class="tlv__delta-text">{{ keyMark.text }}</span></span>
            <button
              v-for="item in lane.items.filter((placed) => placed.group === null)"
              :key="item.event.event.id"
              type="button"
              class="tlv__ev"
              :class="{
                'nl-ev': item.event.event.end || cardOf(item),
                'nl-ev--range tlv__ev--range': item.event.event.end && !cardOf(item),
                'tlv__ev--point': !item.event.event.end,
                'tlv__ev--hair': item.compact && !cardOf(item),
                'tlv__ev--solid': item.event.event.end && !cardOf(item) && drawn(item).width < 5,
                'tlv__ev--tagged': tagged(item),
                'tlv__ev--card': cardOf(item),
                'tlv__ev--triangle': design === 'triangle' && item.compact && item.width < 10,
                'tlv__ev--ghosted': isDragging(item.event.event.id) || isShadowed(item.event.event.id),
                'tlv__ev--moved': links.moved.includes(item.event.event.id),
                'tlv__ev--blocked': links.blocked.includes(item.event.event.id),
                'tlv__ev--found': found === item.event.event.id,
                'tlv__ev--faded': faded(item.event.event.id),
                'tlv__ev--out': !!slides[item.event.event.id],
              }"
              :style="{
                left: `${drawn(item).left}px`,
                top: `${lane.rowTops[item.row]! + 4}px`,
                width: `${chipWidth(item)}px`,
                paddingLeft: titleInset(item),
                '--rail': `${drawn(item).width}px`,
                '--tag-x': tagX([item.event.event.id]),
                '--extent': `${drawn(item).width + item.extent - item.width}px`,
              }"
              :aria-pressed="item.event.event.id === selectedId"
              :data-event-id="item.event.event.id"
              @pointerenter="(hovered = { laneId: lane.laneId, item }), (pointerOn = item.event.event.id)"
              @pointerleave="(hovered = null), (pointerOn = null)"
              @focus="hovered = { laneId: lane.laneId, item }"
              @blur="hovered = null"
              @pointerdown="onEventDown($event, item.event, 'move')"
              @pointermove="onDragMove"
              @pointerup="onDragUp"
              @pointercancel="onDragCancel"
              @click="onEventClick(item.event)"
              @keydown="onEventKey($event, item.event)"
            >
              <span v-if="!item.event.event.end && !cardOf(item)" class="tlv__mark" aria-hidden="true" />
              <!-- A range too short to see at this scale has no ends to drag; Alt+Shift+arrow still changes its end. -->
              <template v-if="!item.compact">
              <span
                class="tlv__handle tlv__handle--start"
                aria-hidden="true"
                @pointerdown.stop="onEventDown($event, item.event, 'start')"
              />
              <span
                class="tlv__handle tlv__handle--end"
                aria-hidden="true"
                @pointerdown.stop="onEventDown($event, item.event, 'end')"
              />
              </template>
              <!-- The name: in the core or the card when it fits there, else in a framed tag beside the core. -->
              <template v-if="item.inside && !item.nameHidden">
                <span class="tlv__text" data-tip-clipped>{{ item.event.event.title }}</span>
                <span v-if="originOfItem(item.event)" class="tlv__origin"><TimelineOrigin :origin="originOfItem(item.event)!" /></span>
              </template>
              <span v-else-if="tagged(item)" class="tlv__tag">
                <span class="tlv__text">{{ item.event.event.title }}</span>
                <span v-if="originOfItem(item.event)" class="tlv__origin"><TimelineOrigin :origin="originOfItem(item.event)!" /></span>
              </span>
              <span v-if="cardOf(item)" class="tlv__rail" aria-hidden="true" />
              <span class="tlv__sr">
                {{ item.nameHidden ? `${item.event.event.title} ` : '' }}
                {{ item.event.event.start ? formatDate(item.event.event.start, item.event.event.precision) : '' }}
              </span>
            </button>
            <!-- A run of short events, merged at the top of the lane until the view is fine enough to show each. -->
            <button
              v-for="g in shownGroups(lane)"
              :key="g.key"
              type="button"
              class="tlv__group"
              :class="[`tlv__group--${timelineLayout.grouping}`, { 'tlv__group--faded': g.members.every((m) => faded(m.event.id)) }]"
              :style="{ left: `${g.x}px`, top: `${lane.rowTops[g.row]! + 4}px`, width: `${groupWidth(g)}px`, '--tag-x': tagX(g.members.map((m) => m.event.id)) }"
              :aria-pressed="groupSelected(g)"
              :aria-label="label(`${g.text}，放大顯示`, `${g.text}, zoom in`)"
              :data-group="g.key"
              :data-event-ids="g.members.map((m) => m.event.id).join(' ')"
              @pointerenter="hoveredGroup = g"
              @pointerleave="hoveredGroup = null"
              @focus="hoveredGroup = g"
              @blur="hoveredGroup = null"
              @click="openGroup(g)"
            >
              <template v-if="timelineLayout.grouping === 'beam'">
                <span class="tlv__beam" aria-hidden="true" />
                <span class="tlv__tag tlv__group-count" aria-hidden="true">{{ g.text }}</span>
              </template>
              <span v-else aria-hidden="true">{{ g.text }}</span>
            </button>

          </div>
          <div
            v-if="draftGhost && draftGhost.laneId === lane.laneId"
            class="tlv__draft"
            :class="`tlv__draft--${draftGhost.kind}`"
            :style="{ left: `${draftGhost.left}px`, width: `${previewWidth(draftGhost.width, draftGhost.extent)}px`, top: `${draftGhost.rowTop + 4}px` }"
            @pointerdown="onGhostDown($event, 'move')"
            @pointermove="onDragMove"
            @pointerup="onDragUp"
            @pointercancel="onDragCancel"
          >
            <span class="tlv__handle tlv__handle--start" aria-hidden="true" @pointerdown.stop="onGhostDown($event, 'start')" />
            <span class="tlv__handle tlv__handle--end" aria-hidden="true" @pointerdown.stop="onGhostDown($event, 'end')" />
            <span v-if="draftGhost.inside" class="tlv__draft-title">{{ draftTitle }}</span>
            <span v-else class="tlv__tag"><span class="tlv__draft-title">{{ draftTitle }}</span></span>
          </div>
          <span
            v-if="draftGhost && draftGhost.laneId === lane.laneId && draftGhost.outside === 'left'"
            class="tlv__draft-edge tlv__draft-edge--left"
            role="img"
            :aria-label="label('預覽在左側', 'Preview on the left')"
          ><ChevronLeft :size="14" aria-hidden="true" /></span>
          <span
            v-if="draftGhost && draftGhost.laneId === lane.laneId && draftGhost.outside === 'right'"
            class="tlv__draft-edge tlv__draft-edge--right"
            role="img"
            :aria-label="label('預覽在右側', 'Preview on the right')"
          ><ChevronRight :size="14" aria-hidden="true" /></span>
        </div>
        </Transition>
      </div>
      <TimelineLinkLayer :links="links.links" :dragging-id="drag?.moved ? drag.eventId : null" :focus-id="linkFocus ? selectedId : null" :slides="slides" :turn-at-name="timelineLayout.linkByName === 'gap'" :hide-id="removingLink" :ghost="links.preview" />
      <TimelineLinkDots
        :events="events"
        :hover-id="pointerOn"
        :slides="slides"
        @out="dotsOut = $event"
        @removing="removingLink = $event"
        :disabled="!!draft || gestureActive || !!drag?.moved"
      />
    </div>
    <div v-else-if="calendarName" key="folded" class="tlv__folded-block">
      <button
        v-if="timeline"
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost tlv__fold"
        aria-expanded="false"
        :aria-label="label(`展開 ${calendarName}`, `Expand ${calendarName}`) + lockedSuffix(blockLockKey)"
        @click="toggleBlock"
        @mousedown.middle.prevent="onFoldAux($event, blockLockKey, true)"
        @contextmenu="openFoldMenu($event, blockLockKey)"
        @keydown="onFoldKey($event, blockLockKey)"
      ><Lock v-if="locks[blockLockKey]" :size="12" class="tlv__lock" aria-hidden="true" /><ChevronRight v-else :size="12" class="tlv__chev" aria-hidden="true" /></button>
      <p class="tlv__calendar">{{ calendarName }}</p>
      <span v-if="timeline" class="tlv__folded">{{ label(`已折疊 · ${events.length} 個事件`, `Folded · ${events.length} events`) }}</span>
    </div>
    </Transition>

    <section v-if="unscheduledAll.length" class="nl-glass nl-glass--panel tlv__tray" :aria-label="label('未排程事件', 'Unscheduled events')">
      <div class="tlv__tray-head">
        <h2 class="tlv__tray-title">
          {{ label('未排程事件', 'Unscheduled') }}
          <span class="tlv__count">{{ unscheduledAll.length }}</span>
        </h2>
        <span class="tlv__tray-hint">{{ label('拖到軌道上即可排程', 'Drag onto a lane to schedule') }}</span>
      </div>
      <ul class="tlv__tray-list">
        <li v-for="item in unscheduled" :key="item.event.id">
          <button
            type="button"
            class="nl-tag"
            :aria-pressed="item.event.id === selectedId"
            @pointerdown="onChipDown($event, item)"
            @pointermove="onChipMove"
            @pointerup="onChipUp"
            @pointercancel="chipDrag = null"
            @click="onChipClick(item)"
          >{{ item.event.title }}<span v-if="originOfItem(item)" class="tlv__origin"><TimelineOrigin :origin="originOfItem(item)!" /></span></button>
        </li>
      </ul>
    </section>

    <p v-if="events.length > 0" class="tlv__caption">{{ caption }}</p>
    <ContextMenu
      v-if="foldMenu"
      :x="foldMenu.x"
      :y="foldMenu.y"
      :rows="foldMenuRows"
      :label="label('折疊選單', 'Fold menu')"
      @select="onFoldMenuSelect"
      @dismiss="onFoldMenuDismiss"
    />
    <div
      v-if="dragTip && drag"
      class="tlv__drag-tip"
      aria-hidden="true"
      :style="{ left: `${drag.x + 14}px`, top: `${drag.y - 34}px` }"
    >{{ dragTip }}</div>
  </div>
</template>

<style scoped>
.tlv__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.tlv__scroll { position: relative; min-width: 0; border-radius: var(--radius-lg); }
.tlv__row { display: grid; grid-template-columns: 160px minmax(0, 1fr); align-items: stretch; border-bottom: 1px solid var(--border); }
.tlv__viewport { position: relative; min-width: 0; overflow: hidden; }
.tlv__nav { display: flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface-0); }
.tlv__fold { flex: none; }
/* One chevron that turns, so folding reads as the same control changing state. */
.tlv__chev { transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1); }
.tlv__chev.is-open { transform: rotate(90deg); }
.tlv--still .tlv__chev { transition: none; }
/* A locked fold state shows a lock in place of the chevron. */
.tlv__fold .tlv__lock { color: var(--accent-text); }
/* The folded note and the lane's track share one cell, so one shrinks while the other grows. */
.tlv__cell { grid-row: 1; grid-column: 2; overflow: hidden; }
/* Fold, mark and name keep one left edge in every row; the fold button centres on the first event row. */
.tlv__name .tlv__fold, .tlv__head-name .tlv__fold { position: absolute; left: 4px; top: 50%; transform: translateY(-50%); }
.tlv__name .tlv__fold { top: calc(6px + var(--tlv-inset, 0px)); transform: none; }
.tlv__lane { display: flex; align-items: center; gap: 6px; max-width: 100%; min-width: 0; }
.tlv__lane-text { flex: 0 1 auto; }
.tlv__folded { margin: 0; align-self: start; padding-top: calc(9px + var(--tlv-inset, 0px)); color: var(--ink-muted); font-size: 12px; line-height: 18px; }
.tlv__folded-block { position: relative; display: flex; align-items: center; gap: var(--space-2); min-height: 40px; padding-left: 33px; }
.tlv__folded-block .tlv__fold { position: absolute; left: 5px; top: 50%; transform: translateY(-50%); }
.tlv__row--folded { min-height: 36px; }
/* The header shares the rows' columns: the calendar name over the lane names, the arrows at the two edges of the track. */
.tlv__axis-head { grid-row: 1; grid-column: 1 / -1; display: grid; grid-template-columns: 160px minmax(0, 1fr); align-items: center; padding: var(--space-2) 0; }
.tlv__head-name { position: relative; display: flex; align-items: center; min-width: 0; min-height: 30px; padding-left: 32px; }
.tlv__head-name .tlv__calendar { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tlv__head-nav { display: flex; align-items: center; justify-content: space-between; padding-right: var(--space-2); }
.tlv__row--axis > .tlv__viewport { grid-row: 2; grid-column: 2; }
/* The axis stays in view over a tall calendar, and each lane's name stays under it while its lane scrolls.
   The page pads its scroller by --space-3, so the axis sticks that far up to meet the scroller's top edge. */
.tlv__row--axis {
  position: sticky;
  top: calc(-1 * var(--space-3));
  z-index: 3;
  border-bottom-color: var(--border-strong);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  /* The panel's own tone over the page colour, opaque, so nothing scrolled under the axis shows through. */
  background: color-mix(in srgb, var(--surface-2) var(--glass-bg-panel), var(--surface-0));
}
.tlv__name { position: sticky; top: calc(var(--tlv-axis-h, 0px) - var(--space-3)); z-index: 2; align-self: start; display: flex; align-items: center; min-width: 0; padding: calc(9px + var(--tlv-inset, 0px)) 8px 9px 32px; color: var(--ink); font-size: 13px; line-height: 18px; }
.tlv__track { position: relative; }
.tlv__track--axis { height: 28px; }
/* One line per tick, at the tick's own place: months and custom calendar units are not all the same width. */
.tlv__line { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--border); pointer-events: none; }
.tlv__tick { position: absolute; top: 6px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tlv__ev { position: absolute; display: flex; align-items: center; gap: 6px; max-width: 100%; overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; cursor: grab; }
.tlv__ev--ghosted { opacity: 0.4; }
@media (prefers-reduced-motion: no-preference) { .tlv__ev--moved { outline: 2px solid var(--accent); outline-offset: 2px; } }
.tlv__ev--blocked { outline: 2px solid var(--danger); outline-offset: 2px; }
/* What a keyboard step changed: a band from the old edge to the new one, with the step count beside it. */
.tlv__delta { position: absolute; z-index: 2; height: 28px; border-inline: 1px dashed var(--accent-text); background: color-mix(in srgb, var(--accent) 22%, transparent); pointer-events: none; animation: tlv-delta 1.4s ease-in both; }
.tlv__delta-text { position: absolute; top: 50%; padding: 0 4px; border-radius: var(--radius-sm); background: var(--surface-3); color: var(--accent-text); font-family: var(--font-mono); font-size: 11px; line-height: 16px; white-space: nowrap; transform: translateY(-50%); }
.tlv__delta--start .tlv__delta-text { right: calc(100% + 4px); }
.tlv__delta--end .tlv__delta-text { left: calc(100% + 4px); }
@keyframes tlv-delta { 0%, 70% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .tlv__delta { animation: none; } }
.tlv--still .tlv__delta { animation: none; }
/* The event a skip button brought into view, marked for a moment instead of selected. */
.tlv__ev--found { outline: 2px solid var(--focus-ring); outline-offset: 2px; animation: tlv-found 1.2s ease-out both; }
@keyframes tlv-found { 0%, 60% { outline-color: var(--focus-ring); } 100% { outline-color: transparent; } }
@media (prefers-reduced-motion: reduce) { .tlv__ev--found { animation: none; } }
.tlv__handle { position: absolute; top: 0; bottom: 0; z-index: 1; display: flex; align-items: center; justify-content: center; width: 8px; cursor: ew-resize; opacity: 0; }
.tlv__handle--start { left: 0; }
.tlv__handle--end { right: 0; }
.tlv__handle::after { content: ''; width: 4px; height: 16px; border-radius: 2px; background: var(--accent); }
.tlv__ghost-title { min-width: 0; padding: 0 6px; overflow: hidden; color: var(--ink); font-size: 12px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
.tlv__ev:hover .tlv__handle, .tlv__ev:focus-visible .tlv__handle, .tlv__ev[aria-pressed="true"] .tlv__handle, .tlv__handle:hover { opacity: 1; }
.tlv--dragging * { -webkit-user-select: none; user-select: none; cursor: grabbing; }
.tlv--dragging .tlv__handle, .tlv--dragging .tlv__handle * { cursor: ew-resize; }
:global(body.tlv-resizing *) { cursor: ew-resize !important; }
.tlv__ghost--move { z-index: 2; }
.tlv__ghost--invalid { border-color: var(--danger); background: transparent; }
.tlv__draft { position: absolute; top: 4px; height: 28px; box-sizing: border-box; border: 1.5px dashed var(--entity-event); border-radius: var(--radius-md); opacity: 0.7; cursor: grab; touch-action: none; }
.tlv__draft:hover .tlv__handle { opacity: 1; }
.tlv__draft-title { display: block; padding: 0 6px; overflow: hidden; color: var(--ink); font-size: 12px; line-height: 25px; text-overflow: ellipsis; white-space: nowrap; }
/* A preview's name that does not fit its core sits in a dashed tag beside it, where the saved event's would. */
.tlv__ghost .tlv__tag, .tlv__draft .tlv__tag { top: 1.5px; border-style: dashed; box-shadow: none; pointer-events: none; }
.tlv__tag .tlv__ghost-title, .tlv__tag .tlv__draft-title { padding: 0; overflow: visible; line-height: 20px; }
.tlv__draft-edge { position: absolute; top: 0; bottom: 0; z-index: 3; display: flex; align-items: center; justify-content: center; width: 16px; color: var(--accent-text); background: var(--accent-tint); pointer-events: none; }
.tlv__draft-edge--left { left: 0; }
.tlv__draft-edge--right { right: 0; }
.tlv__drag-tip { position: fixed; z-index: 10; padding: 2px 8px; border-radius: var(--radius-md); background: var(--ink); color: var(--surface-0); font-family: var(--font-mono); font-size: 11px; line-height: 16px; white-space: nowrap; pointer-events: none; }
.tlv__ev[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tlv__ghost { position: absolute; top: 4px; height: 28px; display: flex; align-items: center; justify-content: center; border: 1.5px dashed var(--accent-text); border-radius: var(--radius-md); background: var(--accent-tint); pointer-events: none; }
.tlv__hint { color: var(--accent-text); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }
/* The core holds an event's exact time, in one look at every width: a tinted range with an accent edge at its
   exact start and end. Thinner than 5px the edges meet, so it is a solid accent bar. */
.tlv__ev.tlv__ev--range { box-sizing: border-box; border-left: 2px solid var(--accent); border-right: 2px solid var(--accent); }
.tlv__ev.tlv__ev--solid { border: 0; border-radius: 1px; background: var(--accent); box-shadow: none; }
.tlv__ev.tlv__ev--hair { min-width: 0; padding: 0; overflow: visible; }
/* A core too short for its name: only its accent ends on the faint tint, with no outline or rounded box, so it
   reads as the same mark as its thinner neighbours. */
.tlv--fill-ends .tlv__ev.tlv__ev--hair.tlv__ev--range { border-top: 0; border-bottom: 0; border-radius: 2px; box-shadow: none; }
/* The solid look: every core too short for its name is a solid accent bar. */
.tlv--fill-solid .tlv__ev.tlv__ev--hair.tlv__ev--range { border: 0; border-radius: 2px; background: var(--accent); box-shadow: none; }
/* The deeper tint, for every range core that is not already solid. */
.tlv--deep .tlv__ev.tlv__ev--range:not(.tlv__ev--solid) { background: color-mix(in srgb, var(--accent) 32%, transparent); }
.tlv--deep.tlv--fill-solid .tlv__ev.tlv__ev--hair.tlv__ev--range { background: var(--accent); }
/* A point: a line at its exact time with a head, centred on the time. */
.tlv__ev.tlv__ev--point { height: 28px; padding: 0; border: 0; background: transparent; box-shadow: none; overflow: visible; }
.tlv__mark { position: absolute; top: 0; bottom: 0; left: calc(50% - 1px); width: 2px; background: var(--accent); }
.tlv__mark::after { content: ''; position: absolute; top: 9px; left: -4px; width: 10px; height: 10px; border-radius: 3px; background: var(--accent); }
/* Thin cores and points get a wider hit area than they look. */
.tlv__ev--hair::before, .tlv__ev--point::before { content: ''; position: absolute; inset: 0 -6px; }
/* The triangle design: a triangle under a bar too thin to aim at, inside the bar's own height. */
.tlv__ev--triangle { background: linear-gradient(var(--accent), var(--accent)) top / 100% calc(100% - 8px) no-repeat !important; }
.tlv__ev--triangle::after { content: ''; position: absolute; bottom: 0; left: 50%; width: max(10px, 100%); height: 7px; transform: translateX(-50%); background: var(--accent); clip-path: polygon(50% 0, 100% 100%, 0 100%); }
/* A name with no room in its core sits in a framed tag 4px past it (TAG_GAP_PX); it is part of the button, so it
   can be clicked and dragged as the event. */
.tlv__ev--tagged { overflow: visible; }
.tlv__tag { position: absolute; top: 3px; left: calc(100% + var(--tag-x, 4px)); display: flex; align-items: center; gap: 4px; box-sizing: border-box; height: 22px; padding: 0 7px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-3); box-shadow: var(--shadow-sm); color: var(--ink); font-size: 12px; line-height: 20px; white-space: nowrap; }
.tlv__tag .tlv__text { overflow: visible; }
.tlv__ev--point .tlv__tag { left: calc(100% + var(--tag-x, 3px)); }
/* The gap before a tag still belongs to the event, so the pointer keeps it hovered while the tag slides away. */
.tlv__tag::before { content: ''; position: absolute; top: 0; bottom: 0; right: 100%; width: calc(var(--tag-x, 4px) + 1px); }
/* An event with its dots out rises over its neighbours; nothing else moves. */
.tlv__ev--out { z-index: 2; }
/* One outline around a selected event, its core and its tag together. */
/* A selected event with its name beside it: the core and the tag each get the selection outline at their own edge. */
.tlv__ev--tagged[aria-pressed="true"] .tlv__tag { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
/* The card design: a framed name card, the exact time a rail along its bottom. */
.tlv__ev.tlv__ev--card { box-sizing: border-box; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface-3); }
.tlv__rail { position: absolute; left: 0; bottom: 0; width: var(--rail); height: 4px; border-radius: 1px; background: var(--accent); pointer-events: none; }
.tlv__ev--card.tlv__ev--point .tlv__rail { width: 10px; height: 8px; border-radius: 0; clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.tlv__ev--card .tlv__handle--end { right: auto; left: calc(var(--rail) - 8px); }
.tlv__ev { z-index: 1; }
/* Events the selected one does not link to step back, so its links read through. */
.tlv__ev--faded, .tlv__group--faded { opacity: 0.3; }
/* The tooltip of an event whose name or length does not show in full. */
.tlv__tip { position: fixed; z-index: var(--layer-tip); display: flex; flex-direction: column; padding: 6px 9px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-3); box-shadow: var(--shadow-md); color: var(--ink); font-size: 12px; line-height: 18px; white-space: nowrap; pointer-events: none; }
.tlv__tip strong { font-size: 13px; }
.tlv__tip-list { margin: 2px 0 0; padding: 0; list-style: none; color: var(--ink); }
.tlv__tip-list li span { margin-left: 8px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.tlv__tip-hint { margin-top: 4px; }
/* A merged run of short events. Click to zoom in; it never drags. */
.tlv__group { position: absolute; z-index: 1; height: 28px; padding: 0; border: 0; background: transparent; color: var(--ink); cursor: zoom-in; }
.tlv__group::before { content: ''; position: absolute; inset: 0 -6px; }
.tlv__group:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.tlv__group[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 4px; }
/* An I-beam from the run's first start to where its last event ends: a bar at each end, a line between. */
/* A long, thin I: short ends, so the bar between them reads as the run's length. */
.tlv__beam { position: absolute; inset: 10px 0; box-sizing: border-box; border-left: 2px solid var(--accent); border-right: 2px solid var(--accent); }
.tlv__beam::after { content: ''; position: absolute; left: 0; right: 0; top: calc(50% - 1px); height: 2px; background: var(--accent); }
/* A count chip from the run's first start, at least as wide as the run. */
.tlv__group--chip { box-sizing: border-box; padding: 0 10px; border: 1px solid var(--accent); border-radius: 14px; background: var(--accent-tint); font-size: 12px; line-height: 26px; white-space: nowrap; }
.tlv__tip span { color: var(--ink-muted); }
.tlv__text { overflow: hidden; text-overflow: ellipsis; }
.tlv__origin { color: var(--accent-text); }
.tlv__tray { margin-top: var(--space-4); padding: var(--space-3); border-radius: var(--radius-lg); }
.tlv__tray-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.tlv__tray-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.tlv__tray-hint { color: var(--ink-muted); font-size: 12px; }
.tlv__count { margin-left: 4px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.tlv__tray-list { display: flex; flex-wrap: wrap; gap: 6px; margin: var(--space-2) 0 0; padding: 0; list-style: none; }
.tlv__tray-list .nl-tag { touch-action: none; }
.tlv__tray-list .nl-tag[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tlv__calendar { margin: 0; color: var(--ink); font-size: 14px; font-weight: 600; line-height: 24px; }
.tlv__caption { margin: var(--space-2) 0 var(--space-4); color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }
.nl-btn:focus-visible, .nl-tag:focus-visible, .tlv__ev:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .tlv__ev, .tlv__handle, .nl-btn, .tlv__chev { transition: none; }
}
</style>
