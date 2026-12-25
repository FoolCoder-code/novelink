import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  createEvent,
  createLane,
  deleteEvent,
  deleteLane,
  listEventLinks,
  listEvents,
  listLanes,
  reorderLanes,
  updateLane,
  applyEventOverrides,
  updateEvent,
  type EffectiveEvent,
  type Event,
} from '@/api/timeline'
import type { EffectiveRuleset } from '@/api/calendar'
import { getSetting, setSetting } from '@/api/registry'
import { listEntries, listSlots, listTypes } from '@/api/world'
import { useCalendarStore } from '@/stores/calendar'
import { useSettingsStore } from '@/stores/settings'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useInspectorStore } from '@/stores/inspector'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { sliceCount, stepsBetween } from '@/components/datepicker/logic'
import { DEFAULT_ROW_PITCH, rowInset } from '@/timeline/layout'
import { NO_LANE } from '@/timeline/eventList'
import TimelineView from './TimelineView.vue'

// jsdom has no pointer capture, so the track and chip gestures need a stub.
HTMLElement.prototype.setPointerCapture = vi.fn()

vi.mock('@/api/timeline')
vi.mock('@/api/manuscript')
vi.mock('@/api/registry')
vi.mock('@/api/world')

function ev(
  id: string,
  title: string,
  start: Event['start'],
  laneId: string | null,
  source: EffectiveEvent['source'] = 'own',
  overridden: string[] = [],
  end: Event['end'] = null,
): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId,
    start,
    end,
    precision: start ? 'day' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source, overriddenFields: overridden as EffectiveEvent['overriddenFields'] }
}

const day = (year: number, month: number | null, dayOfMonth: number | null = null) => ({
  year,
  month,
  day: dayOfMonth,
  hour: null,
})

let events: EffectiveEvent[]

const gregorianCalendar: EffectiveRuleset = {
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  origin: 'builtin',
  offsetHours: 0,
  yearHours: 8766,
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
}

async function mountView(
  kind: 'project' | 'group' = 'project',
  groupStatus: 'attached' | null = null,
  rulesets: EffectiveRuleset[] = [gregorianCalendar],
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useCalendarStore().rulesets = rulesets
  // These tests read where the view lands; the slide that eases into it has its own tests.
  useSettingsStore().timelineMotion = false
  const toast = useToastStore()
  const pushError = vi.spyOn(toast, 'pushError')
  const push = vi.spyOn(toast, 'push')
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/timeline', component: TimelineView },
      { path: '/group/timeline', component: TimelineView },
      { path: '/db/:typeId/:entryId', component: { render: () => null } },
      { path: '/group/db/:typeId/:entryId', component: { render: () => null } },
    ],
  })
  await router.push(kind === 'group' ? '/group/timeline' : '/timeline')
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, pushError, push, router }
}

/** The panel teleports into the shell inspector, outside the view. */
function inspector(): DOMWrapper<Element> {
  return new DOMWrapper(document.querySelector('#shell-inspector') ?? document.body)
}

/** Opens the event panel's Time tab, which holds the date pickers. */
async function openTimeTab() {
  const tab = inspector().findAll('[role="tab"]').find((t) => t.text().startsWith('時間'))
  if (tab && tab.attributes('aria-selected') !== 'true') await tab.trigger('click')
  await flushPromises()
}

/** Opens the event panel's Data tab and finds a field on it. */
async function dataField(selector: string) {
  const tab = inspector().findAll('[role="tab"]').find((t) => t.text().startsWith('資料'))
  if (tab && tab.attributes('aria-selected') !== 'true') await tab.trigger('click')
  await flushPromises()
  return inspector().find(selector)
}

/** Opens the event panel's Links tab. */
async function openLinksTab() {
  await inspector().findAll('[role="tab"]').find((t) => t.text().startsWith('連結'))?.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  document.body.innerHTML = '<aside id="shell-sidebar"></aside><aside id="shell-inspector"></aside>'
  vi.mocked(listLanes).mockResolvedValue([
    { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
    { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
  ])
  events = []
  vi.mocked(listEvents).mockImplementation(async () => events)
  vi.mocked(listEventLinks).mockResolvedValue([])
  vi.mocked(listEntries).mockResolvedValue([])
  vi.mocked(createEvent).mockResolvedValue(ev('new', 'x', null, null).event)
  vi.mocked(updateEvent).mockResolvedValue(ev('u', 'x', null, null).event)
  vi.mocked(applyEventOverrides).mockResolvedValue(undefined)
})

/** The first tick label of the first block's axis. The label moves with the window, so it shows a scroll. */
function firstTickLabel(wrapper: { find: (selector: string) => DOMWrapper<Element> }): string {
  return wrapper.find('.tlv__track--axis .tlv__tick').text()
}

/** The declarations of the first rule whose selector is exactly `selector` in the style blocks of TimelineView and TimelineBlock. */
function declarations(selector: string): string {
  const styles = ['src/views/TimelineView.vue', 'src/components/timeline/TimelineBlock.vue']
    .map((file) => readFileSync(join(process.cwd(), file), 'utf8'))
    .map((css) => css.slice(css.indexOf('<style scoped>'), css.indexOf('</style>')))
    .join('\n')
  const escaped = selector.replace(/[.>\s]/g, (c) => `\\${c}`)
  return styles.match(new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('TimelineView calendar name', () => {
  const fontSize = (selector: string) => Number(declarations(selector).match(/font-size:\s*(\d+)px/)?.[1])

  it('sets the calendar name one size above the lane title, in bold', () => {
    expect(fontSize('.tlv__calendar')).toBeGreaterThan(fontSize('.tlv__name'))
    expect(declarations('.tlv__calendar')).toMatch(/font-weight:\s*600/)
  })
})

describe('TimelineView header', () => {
  it('keeps the title on one line and lets the toolbar wrap instead of squeezing', () => {
    expect(declarations('.tlv__bar')).toMatch(/flex-wrap: wrap/)
    expect(declarations('.tlv__title')).toMatch(/white-space: nowrap/)
    expect(declarations('.tlv__title')).toMatch(/flex: none/)
  })

  it('never shrinks the primary new-event button', async () => {
    const { wrapper } = await mountView()
    const create = wrapper.findAll('button.tlv__new')
    expect(create).toHaveLength(1)
    expect(create[0]!.text()).toContain('新增事件')
    expect(declarations('.tlv__bar > .nl-btn')).toMatch(/flex: none/)
  })

  it('shows a muted hint in the inspector until an event or lane is opened', async () => {
    const { wrapper } = await mountView()
    expect(inspector().find('.tlv__panel-hint').text()).toContain('選取一個事件，或按「新增事件」/「新增軌道」')
    expect(declarations('.tlv__panel-hint')).toMatch(/color: var\(--ink-muted\)/)
    await wrapper.get('button.tlv__new').trigger('click')
    await flushPromises()
    expect(inspector().find('.tlv__panel-hint').exists()).toBe(false)
  })
})

describe('TimelineView rendering', () => {
  it('renders one row per lane in order, with events placed in date order', async () => {
    events = [
      ev('late', '後來', day(419, 1, 1), 'l2'),
      ev('early', '先前', day(416, 2, 3), 'l2'),
      ev('main', '主線開始', day(415, 1, null), 'l1'),
    ]
    const { wrapper } = await mountView()
    const names = wrapper.findAll('.tlv__name').map((n) => n.text())
    expect(names).toEqual(['', '主線', '林默', '未分軌 No lane'])
    const lane2 = wrapper.findAll('.tlv__row')[2]
    expect(lane2.findAll('.tlv__ev').map((b) => b.find('.tlv__text').text())).toEqual(['先前', '後來'])
  })

  it('shows no empty-state text with no events, and still renders every rail', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.tlv__empty').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('尚無事件')
    expect(wrapper.findAll('.tlv__row').map((row) => row.find('.tlv__name').text())).toEqual(['', '主線', '林默', '未分軌 No lane'])
  })

  it.each(['project', 'group'] as const)('keeps the unassigned row last in a %s window, even with no event in it', async (kind) => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView(kind)
    const last = wrapper.findAll('.tlv__row').at(-1)!
    expect(last.find('.tlv__name').text()).toBe('未分軌 No lane')
    expect(last.find('.tlv__track').attributes('data-lane-key')).toBe(NO_LANE)
  })

  it.each(['project', 'group'] as const)('shows the links and their lines in a %s window', async (kind) => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l2')]
    vi.mocked(listEventLinks).mockResolvedValue([{ id: 'k', aEntryId: 'a', aSide: 'end', bEntryId: 'b', bSide: 'start' }])
    const { wrapper } = await mountView(kind)
    expect(wrapper.find('.tll__link').exists()).toBe(true)
    await wrapper.find('[data-event-id="a"]').trigger('click')
    await flushPromises()
    await openLinksTab()
    expect(inspector().find('.tel__list .nl-item').text()).toContain('B')
  })

  it('renders a rail that holds no events as an empty row with its name', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    const rail = wrapper.findAll('.tlv__row')[2]
    expect(rail.find('.tlv__name').text()).toBe('林默')
    expect(rail.find('svg').exists()).toBe(true)
    expect(rail.findAll('.tlv__ev')).toHaveLength(0)
  })

  it('lists unscheduled events in the tray and keeps them off the axis', async () => {
    events = [ev('a', '舊塔的火', null, 'l1'), ev('b', '已排程', day(417, 1, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.find('.tlv__tray').text()).toContain('舊塔的火')
    expect(wrapper.findAll('.tlv__ev').map((b) => b.find('.tlv__text').text())).toEqual(['已排程'])
  })

  it('reports a failed load through the toast, not inline', async () => {
    vi.mocked(listEvents).mockRejectedValueOnce(new Error('boom'))
    const { wrapper, pushError } = await mountView()
    expect(pushError).toHaveBeenCalled()
    expect(wrapper.find('.tlv__empty').exists()).toBe(false)
    expect(wrapper.find('.tlv__scroll').exists()).toBe(false)
  })
})

describe('TimelineView right panel', () => {
  beforeEach(() => {
    events = []
  })

  it('reports panel content only while the event form or the lane form is open', async () => {
    const { wrapper } = await mountView()
    expect(useInspectorStore().hasContent).toBe(false)
    await addNewEvent(wrapper)
    expect(useInspectorStore().hasContent).toBe(true)
    await addLaneButton(wrapper).trigger('click')
    await flushPromises()
    expect(useInspectorStore().hasContent).toBe(true)
    useInspectorStore().close()
    await flushPromises()
    expect(inspector().find('.tlv__lane-add').exists()).toBe(false)
    expect(useInspectorStore().hasContent).toBe(false)
  })

  it('closes the form through the panel close and drops the docked month wheel with it', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    await openTimeTab()
    expect(document.querySelector('svg.mw.is-docked')).not.toBeNull()
    useInspectorStore().close()
    await flushPromises()
    expect(inspector().find('.tef').exists()).toBe(false)
    expect(document.querySelector('svg.mw.is-docked')).toBeNull()
    expect(useInspectorStore().hasContent).toBe(false)
  })

  it('keeps an unsaved draft when the panel close is refused', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    await (await dataField('.tef input[type="text"]')).setValue('草稿')
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)

    useInspectorStore().close()
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(inspector().find('.tef input[type="text"]').element).toHaveProperty('value', '草稿')
    expect(useInspectorStore().hasContent).toBe(true)
  })
})

describe('TimelineView create flow', () => {
  it('docks the month wheel to the side panel only while the Time tab of the event form is open', async () => {
    events = []
    const { wrapper } = await mountView()
    expect(document.querySelector('svg.mw.is-docked')).toBeNull()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
    expect(document.querySelector('svg.mw.is-docked')).toBeNull()
    await openTimeTab()
    expect(document.querySelector('svg.mw.is-docked')).not.toBeNull()
    await inspector().find('.tef').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(document.querySelector('svg.mw.is-docked')).toBeNull()
  })

  it('creates a scheduled event from the form and selects it', async () => {
    const created = ev('new', '倉庫之夜', day(417, 3, 14), null).event
    vi.mocked(createEvent).mockResolvedValueOnce(created)
    events = []
    const { wrapper } = await mountView()
    events = [ev('new', '倉庫之夜', day(417, 3, 14), null)]
    vi.mocked(listEvents).mockImplementation(async () => events)

    await wrapper.find('.nl-btn--primary').trigger('click')
    await (await dataField('.tef input[type="text"]')).setValue('  倉庫之夜 ')
    await setPart(0, 'year', 417)
    await setPart(0, 'month', 3)
    await setPart(0, 'day', 14)
    await inspector().find('.tef').trigger('submit')
    await flushPromises()

    expect(createEvent).toHaveBeenCalledWith({
      title: '倉庫之夜',
      laneId: null,
      start: { year: 417, month: 3, day: 14, hour: null },
      end: null,
      precision: 'day',
      rulesetId: 'gregorian',
    })
    expect(inspector().find('.tef__mode').text()).toContain('事件')
  })

  it('creates on a chosen lane with that lane\'s calendar', async () => {
    vi.mocked(listLanes).mockResolvedValue([{ rulesetId: 'rs-dune', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' }])
    events = []
    const { wrapper } = await mountView()
    useCalendarStore().rulesets = [gregorianCalendar, { ...gregorianCalendar, id: 'rs-dune', name: '沙丘曆' }]
    await wrapper.find('.nl-btn--primary').trigger('click')
    await (await dataField('select[id$="-calendar"]')).setValue('rs-dune')
    await (await dataField('select[id$="-lane"]')).setValue('l2')
    await (await dataField('.tef input[type="text"]')).setValue('夢')
    await setPart(0, 'year', 417)
    await setPart(0, 'month', 3)
    await setPart(0, 'day', 14)
    await inspector().find('.tef').trigger('submit')
    await flushPromises()

    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ laneId: 'l2', rulesetId: 'rs-dune' }))
  })

  it('updates an existing event with its own calendar', async () => {
    vi.mocked(listLanes).mockResolvedValue([{ rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }])
    const item = ev('a', 'A', day(415, null), 'l1')
    events = [{ ...item, event: { ...item.event, rulesetId: 'rs-dune', precision: 'year' } }]
    await mountView()
    document.querySelector<HTMLElement>('#shell-sidebar .tls__row')!.click()
    await flushPromises()
    await (await dataField('.tef input[type="text"]')).setValue('A2')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()

    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l1', rulesetId: 'rs-dune' }))
  })

  it('lists only the lanes of an existing event calendar in its form', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const laneValues = () => inspector().findAll('select[id$="-lane"] option').map((option) => (option.element as HTMLOptionElement).value)
    const item = ev('a', 'A', day(415, null), 'l1')
    events = [{ ...item, event: { ...item.event, rulesetId: 'rs-dune', precision: 'year' } }]
    await mountView()
    document.querySelector<HTMLElement>('#shell-sidebar .tls__row')!.click()
    await flushPromises()
    expect(laneValues()).toEqual(['', 'l1'])
  })

  it('lists the lanes of the default calendar in the form of a new event', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const { wrapper } = await mountView()
    await wrapper.find('.nl-btn--primary').trigger('click')

    expect(inspector().findAll('select[id$="-lane"] option').map((option) => (option.element as HTMLOptionElement).value)).toEqual(['', 'l2'])
  })

  it('opens the selected event ready to edit, with Save and Cancel only once it changes', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    expect(inspector().find('.tef__mode').text()).toContain('事件')
    expect(inspector().find('.tef input[type="text"]').attributes('disabled')).toBeUndefined()
    expect(inspector().findAll('.tef__delete')).toHaveLength(1)
    expect(inspector().findAll('.tef__head button').some((b) => b.text().startsWith('編輯'))).toBe(false)
    expect(inspector().find('.tef__foot').exists()).toBe(false)
    expect(wrapper.find('.tef').exists()).toBe(false)

    await inspector().find('.tef input[type="text"]').setValue('A2')
    expect(inspector().find('.tef__foot').exists()).toBe(true)
    // Cancel drops the change, once confirmed, and keeps the event open.
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)
    await inspector().findAll('.tef__foot button').find((b) => b.text().startsWith('取消'))!.trigger('click')
    await flushPromises()
    expect((inspector().find('.tef input[type="text"]').element as HTMLInputElement).value).toBe('A')
    expect(inspector().find('.tef__foot').exists()).toBe(false)
  })

  it('docks a live half disc for each side of an open event, and draws no inline wheel in the panel', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await openTimeTab()
    const discs = [...document.querySelectorAll('svg.mw.is-docked')]
    expect(discs.map((d) => d.getAttribute('aria-label'))).toEqual(['開始月份 Start month', '結束月份 End month'])
    // The event has no end yet, so only the start's disc can turn.
    expect(discs.map((d) => d.classList.contains('is-off'))).toEqual([false, true])
    expect(inspector().find('.tef svg.mw').exists()).toBe(false)
  })

  it('refuses an empty title on submit, flags the field and reports one toast', async () => {
    const { wrapper, push } = await mountView()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()

    expect(createEvent).not.toHaveBeenCalled()
    expect(inspector().find('.tef input[type="text"]').attributes('aria-invalid')).toBe('true')
    expect(push).toHaveBeenCalledWith(expect.stringContaining('標題不可為空'), 'error')
  })

  it('reports a backend write failure through the toast', async () => {
    vi.mocked(createEvent).mockRejectedValueOnce(new Error('disk full'))
    const { wrapper, pushError } = await mountView()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await (await dataField('.tef input[type="text"]')).setValue('新事件')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()
    expect(pushError).toHaveBeenCalled()
  })

  it('opens the lane name form from the toolbar, and rejects a blank name with aria-invalid and a toast', async () => {
    const { wrapper, push } = await mountView()
    expect(inspector().find('.tlv__lane-add').exists()).toBe(false)
    await addLaneButton(wrapper).trigger('click')
    const input = inspector().find('.tlv__lane-add input')
    expect(input.attributes('aria-invalid')).toBeUndefined()
    await inspector().find('.tlv__lane-add').trigger('submit')
    expect(push).toHaveBeenCalledWith(expect.stringContaining('軌道名稱不可為空'), 'error')
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('creates a lane from the name form and closes it', async () => {
    const { wrapper } = await mountView()
    await addLaneButton(wrapper).trigger('click')
    await inspector().find('.tlv__lane-add input').setValue('新軌道')
    await inspector().find('.tlv__lane-add').trigger('submit')
    await flushPromises()
    expect(createLane).toHaveBeenCalledWith('新軌道', 'circle', null, 'gregorian')
    expect(inspector().find('.tlv__lane-add').exists()).toBe(false)
  })

  it('keeps the old inline lane form out of the rails', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.tlv__main .tlv__lane-add').exists()).toBe(false)
    expect(wrapper.find('.tlv__main').findAll('button').some((b) => b.text().startsWith('新增軌道'))).toBe(false)
  })
})

/** The toolbar's add-lane button. */
/** Date parts of the form's pickers in DOM order: the start's year, month, day and hour, then the end's. */
const PART_ORDER = ['year', 'month', 'day', 'hour'] as const

/** Presses an arrow key `times` times on a ruler. */
async function press(el: Pick<DOMWrapper<Element>, 'trigger'>, key: 'ArrowRight' | 'ArrowLeft', times: number) {
  for (let i = 0; i < times; i++) await el.trigger('keydown', { key })
}

/** Clicks the wheel slice `offset` steps from the selection, at the slice's centre angle. jsdom has no layout, so the wheel gets a 220px box. */
function clickSlice(wheel: Element, offset: number, slices: number) {
  wheel.getBoundingClientRect = () => ({ left: 0, top: 0, width: 220, height: 220, right: 220, bottom: 220 }) as DOMRect
  const angle = Math.PI - offset * ((2 * Math.PI) / slices)
  wheel.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 110 + 90 * Math.cos(angle), clientY: 110 + 90 * Math.sin(angle) }))
}

/** The month wheel of a side. A docked wheel is teleported out of the picker, so the active side looks on the page root. */
function wheelOf(picker: DOMWrapper<Element>, side: 0 | 1): Element {
  // Each side docks its own disc. Earlier tests may leave theirs mounted, so the newest one of the side is the last.
  const name = side === 0 ? '開始' : '結束'
  return picker.find('svg.mw').exists() ? picker.get('svg.mw').element : [...document.querySelectorAll(`svg.mw.is-docked[aria-label^="${name}"]`)].at(-1)!
}

/** Sets one part of one side of the form's picker, as a user does: a typed year, then the wheel or a ruler by keyboard. */
async function setPart(side: 0 | 1, part: (typeof PART_ORDER)[number], text: number | string, monthCount = 12) {
  const value = Number(text)
  await openTimeTab()
  const picker = inspector().findAll('.vdr__side')[side]
  // Both sides show, one above the other, each with its own docked wheel.
  await picker.trigger('pointerdown')
  if (part === 'year') {
    const year = picker.get('input')
    await year.setValue(String(value))
    await year.trigger('keydown', { key: 'Enter' })
  } else if (part === 'month') {
    // A month beyond the visible five-back, six-forward window is reached in two clicks.
    for (let guard = 0; guard < 3; guard++) {
      const wheel = wheelOf(picker, side)
      const current = Number(wheel.querySelector('[aria-checked="true"]')!.getAttribute('aria-label')!.replace('月', '')) - 1
      const d = stepsBetween(current, value - 1, monthCount)
      if (d === 0) break
      clickSlice(wheel, Math.max(-5, Math.min(6, d)), sliceCount(monthCount))
      await flushPromises()
    }
  } else {
    const ruler = picker.get(`[role="slider"][aria-label="${part === 'day' ? '日 Day' : '時 Hour'}"]`)
    let current = Number(ruler.attributes('aria-valuenow'))
    if (ruler.find('.ruler__mark').classes().includes('is-dim')) {
      await press(ruler, 'ArrowRight', 1)
      current = (part === 'day' ? 1 : 0) + 1
    }
    await press(ruler, value >= current ? 'ArrowRight' : 'ArrowLeft', Math.abs(value - current))
  }
  await flushPromises()
}

function addLaneButton(wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }): DOMWrapper<Element> {
  return wrapper.findAll('button').find((b) => b.text().startsWith('新增軌道'))!
}

describe('TimelineView rails window', () => {
  const navButton = (wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }, name: string) =>
    wrapper.findAll('.tlv__nav button').find((b) => b.attributes('aria-label')?.startsWith(name))!

  it('steps past the events with the one-step arrows', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(425, 1), 'l1')]
    const { wrapper } = await mountView()
    const start = Number(firstTickLabel(wrapper).slice(1))
    await navButton(wrapper, '往後 1 年').trigger('click')
    await navButton(wrapper, '往後 1 年').trigger('click')
    expect(firstTickLabel(wrapper)).toBe(`Y${start + 2}`)
  })
  it('keeps the rails inside the viewport, with no horizontal scroll container', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.findAll('.tlv__viewport').length).toBe(4)
    expect(wrapper.find('.tlv__viewport [data-lane-key="l1"]').exists()).toBe(true)
  })

  it('offers day and hour scales with their own tick labels', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.findAll('.tlv__scale-btn')).toHaveLength(4)
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('日'))!.trigger('click')
    expect(wrapper.findAll('.tlv__tick')[0].text()).toBe('Y414-01-01')
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('時'))!.trigger('click')
    expect(wrapper.findAll('.tlv__tick')[0].text()).toBe('Y414-01-01 00:00')
  })
})

describe('TimelineView group rules', () => {
  const inherited = ev('g1', '群組事件', day(417, 3, 14), 'l1', 'group')

  it('opens an inherited event read-only, with override actions', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    expect(inspector().find('.tef .ob--group').text()).toContain('群組 Group')
    expect(inspector().find('.tef input[type="text"]').attributes('disabled')).toBeDefined()
    expect(inspector().find('button[aria-label^="覆寫標題"]').exists()).toBe(true)
  })

  it('overrides a field in one call and never calls updateEvent for an inherited event', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    await inspector().find('button[aria-label^="覆寫標題"]').trigger('click')
    await flushPromises()
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith('g1', { title: '群組事件' }, [])
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('overrides the date fields together in one call', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await openTimeTab()
    await inspector().find('button[aria-label^="覆寫日期"]').trigger('click')
    await flushPromises()

    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith(
      'g1',
      { start: inherited.event.start, end: null, precision: 'day' },
      [],
    )
  })

  it('saves only the changed overridden field of an inherited event', async () => {
    events = [{ ...inherited, source: 'overridden', overriddenFields: ['title'] }]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await (await dataField('.tef input[type="text"]')).setValue('新標題')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()

    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith('g1', { title: '新標題' }, [])
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('reverts an overridden field in one call', async () => {
    events = [{ ...inherited, source: 'overridden', overriddenFields: ['title'] }]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await inspector().find('button[aria-label^="還原標題"]').trigger('click')
    await flushPromises()
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith('g1', {}, ['title'])
  })

  it('leaves the scene, participant and description fields out of the panel', async () => {
    const { wrapper } = await mountView('group')
    await wrapper.find('.nl-btn--primary').trigger('click')
    expect(inspector().text()).not.toContain('對應稿件')
    expect(inspector().text()).not.toContain('參與者')
    expect(inspector().find('textarea').exists()).toBe(false)
  })

  it('opens the selected event entry from the panel, in the project or the group database', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    vi.mocked(listEntries).mockResolvedValue([{ id: 'a', typeId: 't-event', name: 'A' } as Awaited<ReturnType<typeof listEntries>>[number]])
    const project = await mountView('project')
    await project.wrapper.find('.tlv__ev').trigger('click')
    await inspector().find('.tef__goto button').trigger('click')
    await flushPromises()
    expect(project.router.currentRoute.value.fullPath).toBe('/db/t-event/a')
    project.wrapper.unmount()
    const group = await mountView('group')
    await group.wrapper.find('.tlv__ev').trigger('click')
    await inspector().find('.tef__goto button').trigger('click')
    await flushPromises()
    expect(group.router.currentRoute.value.fullPath).toBe('/group/db/t-event/a')
  })
})

describe('TimelineView scales, views and lanes', () => {
  /** Every track spans x 0..2000 and y 0..200, so pixel x maps straight onto the axis. */
  function stubTracks() {
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 2000, bottom: 200, width: 2000, height: 200, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect)
  }

  /** Only the lane track with this key has a box, so a drop lands on that lane and on no other track. */
  function stubOnlyLane(key: string) {
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const on = this.dataset.laneKey === key
      const [l, t] = on ? [0, 0] : [-9999, -9999]
      return { left: l, top: t, right: on ? 2000 : -9998, bottom: on ? 200 : -9998, width: on ? 2000 : 1, height: on ? 200 : 1, x: l, y: t, toJSON: () => ({}) } as DOMRect
    })
  }

  /** Dispatches a pointer step as a MouseEvent, since jsdom has no PointerEvent to carry `button`. */
  async function fire(target: DOMWrapper<Element>, type: string, clientX: number, clientY = 10) {
    target.element.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY }))
    await flushPromises()
  }

  afterEach(() => vi.restoreAllMocks())

  it('switches the scale and zooms the axis with the ticks', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.findAll('.tlv__tick').map((t) => t.text().replace(/\s+/g, ' ').trim())[0]).toContain('Y413')
    const month = wrapper.findAll('.tlv__scale-btn').find((b) => b.text().includes('月'))!
    await month.trigger('click')
    expect(month.attributes('aria-checked')).toBe('true')
    expect(wrapper.findAll('.tlv__tick').map((t) => t.text())).toContain('Y414-01')
  })

  it('zooms the axis, draws each gridline at its tick, and stops at both ends', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l1')]
    const { wrapper } = await mountView()
    const zoomIn = () => wrapper.find('button[aria-label^="放大"]')
    const zoomOut = () => wrapper.find('button[aria-label^="縮小"]')
    const lefts = (selector: string) => wrapper.findAll(selector).map((t) => parseFloat((t.element as HTMLElement).style.left))
    const tickSpacing = () => {
      const [first, second] = lefts('.tlv__tick')
      return second - first
    }
    const linesOnTicks = () => lefts('.tlv__tick').every((x) => lefts('[data-lane-key="l1"] .tlv__line').includes(x))
    expect(tickSpacing()).toBeCloseTo(120)
    expect(linesOnTicks()).toBe(true)
    await zoomIn().trigger('click')
    expect(wrapper.find('.tlv__zoom-value').text()).toBe('150%')
    expect(tickSpacing()).toBeCloseTo(180)
    expect(linesOnTicks()).toBe(true)
    await zoomOut().trigger('click')
    await zoomOut().trigger('click')
    expect(wrapper.find('.tlv__zoom-value').text()).toBe('75%')
    expect(tickSpacing()).toBeCloseTo(90)
    await zoomOut().trigger('click')
    expect(wrapper.find('.tlv__zoom-value').text()).toBe('50%')
    expect(zoomOut().attributes('disabled')).toBeDefined()
    for (let i = 0; i < 4; i++) await zoomIn().trigger('click')
    expect(wrapper.find('.tlv__zoom-value').text()).toBe('200%')
    expect(zoomIn().attributes('disabled')).toBeDefined()
  })

  it('shows the same events as a table and as a list, then returns to the timeline', async () => {
    events = [ev('a', '舊塔', day(415, 1), 'l1'), ev('b', '沈舟', null, 'l2')]
    const { wrapper } = await mountView()
    const modeButton = (text: string) => wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith(text))!
    await modeButton('表格').trigger('click')
    expect(wrapper.find('.tel__table').exists()).toBe(true)
    expect(wrapper.find('.tlv__scroll').exists()).toBe(false)
    await modeButton('清單').trigger('click')
    expect(wrapper.findAll('.tel__row')).toHaveLength(2)
    await modeButton('時間軸').trigger('click')
    expect(wrapper.find('.tlv__scroll').exists()).toBe(true)
  })

  it('hides a lane from the timeline through the lane menu', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l2')]
    const { wrapper } = await mountView()
    expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(true)
    await wrapper.find('.lm__toggle').trigger('click')
    await wrapper.find('input[aria-label^="顯示 林默"]').setValue(false)
    expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(false)
    expect(wrapper.find('.lm__toggle').text()).toContain('2/3')
  })

  it('edits an own lane shape and color in the lane form', async () => {
    events = []
    const { wrapper } = await mountView()
    await wrapper.find('.lm__toggle').trigger('click')
    await wrapper.find('button[aria-label^="編輯 主線"]').trigger('click')
    await flushPromises()
    expect(inspector().find('.tlv__lane-add').attributes('aria-label')).toContain('編輯軌道')
    await inspector().find('.lap__option[aria-checked="false"]').trigger('click')
    await inspector().find('.tlv__lane-add').trigger('submit')
    await flushPromises()
    expect(updateLane).toHaveBeenCalledWith('l1', '主線', 'diamond', null, 'gregorian')
    expect(createLane).not.toHaveBeenCalled()
  })

  it('renames, reorders and deletes own lanes through the lane menu', async () => {
    events = []
    const { wrapper } = await mountView()
    const confirm = useConfirmStore()
    await wrapper.find('.lm__toggle').trigger('click')
    await wrapper.find('input.lm__name').setValue('卷一')
    expect(updateLane).toHaveBeenCalledWith('l1', '卷一', 'circle', null, 'gregorian')
    await wrapper.find('button[aria-label^="下移 主線"]').trigger('click')
    expect(reorderLanes).toHaveBeenCalledWith(['l2', 'l1'])
    await wrapper.find('button[aria-label^="刪除 林默"]').trigger('click')
    await flushPromises()
    expect(confirm.request?.danger).toBe(true)
    confirm.answer(true)
    await flushPromises()
    expect(deleteLane).toHaveBeenCalledWith('l2')
  })

  it('blocks a rename to another lane name and marks that field invalid', async () => {
    events = []
    const { wrapper } = await mountView()
    await wrapper.find('.lm__toggle').trigger('click')
    await wrapper.find('input.lm__name').setValue('林默')
    await flushPromises()
    expect(updateLane).not.toHaveBeenCalled()
    expect(wrapper.find('input.lm__name').attributes('aria-invalid')).toBe('true')
  })

  it('marks group lanes read-only, with no edit controls and no creation on them', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'g1', name: '群組線', sort: 0, shape: 'circle', color: null, origin: 'group' },
    ])
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.find('[data-lane-key="g1"]').exists()).toBe(true)
    expect(wrapper.findAll('.tlv__origin').some((o) => o.text().includes('繼承'))).toBe(true)
    stubTracks()
    const track = wrapper.find('[data-lane-key="g1"]')
    await fire(track, 'pointerdown', 240)
    await fire(track, 'pointerup', 240)
    await flushPromises()
    expect(inspector().find('.tlv__inspector').exists()).toBe(false)
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('opens an event of the clicked unit on a lane, ending where it starts', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    stubTracks()
    const track = wrapper.find('[data-lane-key="l1"]')
    await fire(track, 'pointerdown', 240)
    await fire(track, 'pointerup', 240)
    await flushPromises()
    expect(inspector().find('.tef__mode').text()).toContain('新增事件')
    expect(inspector().find('.tef__when dd').text()).toContain('Y416')
    await openTimeTab()
    const sides = inspector().findAll('.vdr__side input')
    expect(sides.map((input) => (input.element as HTMLInputElement).value)).toEqual(['416', '416'])
  })

  it('makes a click at the hour scale last that hour, since an hour end is an instant', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('時'))!.trigger('click')
    await flushPromises()
    stubTracks()
    const track = wrapper.find('[data-lane-key="l1"]')
    await fire(track, 'pointerdown', 240)
    await fire(track, 'pointerup', 240)
    await flushPromises()
    const [start, end] = inspector().findAll('.tef__when dd').map((dd) => dd.text())
    const hour = (text: string) => Number(text.match(/(\d\d):00$/)![1])
    expect(end).not.toBe(start)
    expect(hour(end!)).toBe((hour(start!) + 1) % 24)
  })

  it('shows a ghost while dragging and creates a range from the snapped span', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    stubTracks()
    const track = wrapper.find('[data-lane-key="l1"]')
    await fire(track, 'pointerdown', 240)
    await fire(track, 'pointermove', 600)
    expect(wrapper.find('.tlv__ghost').exists()).toBe(true)
    expect(wrapper.find('.tlv__hint').text()).toContain('36')
    const ghostWidth = (wrapper.find('.tlv__ghost').element as HTMLElement).style.width
    await fire(track, 'pointerup', 600)
    await flushPromises()
    const created = ev('new', '長期戰', day(416, 1), 'l1', 'own', [], day(418, 12)).event
    vi.mocked(createEvent).mockResolvedValueOnce(created)
    events = [...events, ev('new', '長期戰', day(416, 1), 'l1', 'own', [], day(418, 12))]
    await (await dataField('.tef input[type="text"]')).setValue('長期戰')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()
    expect((wrapper.find('[data-lane-key="l1"] .tlv__ev[aria-pressed="true"]').element as HTMLElement).style.width).toBe(ghostWidth)
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '長期戰',
        laneId: 'l1',
        start: { year: 416, month: 1, day: null, hour: null },
        // 36 months, January 416 through December 418.
        end: { year: 418, month: 12, day: null, hour: null },
        precision: 'month',
      }),
    )
  })

  describe('create preview centring', () => {
    const axisShift = (wrapper: { find: (selector: string) => DOMWrapper<Element> }) =>
      (wrapper.find('.tlv__track--axis').element as HTMLElement).style.transform
    const previewCentre = (wrapper: { find: (selector: string) => DOMWrapper<Element> }) => {
      const ghost = wrapper.find('.tlv__draft').element as HTMLElement
      return parseFloat(ghost.style.left) + parseFloat(ghost.style.width) / 2
    }
    const setDate = async (year: string, month = 3, dayOfMonth = 14) => {
      await setPart(0, 'year', Number(year))
      await setPart(0, 'month', month)
      await setPart(0, 'day', dayOfMonth)
    }
    it('centres the preview as its date becomes complete, and re-centres on each date change', async () => {
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
      try {
        events = [ev('a', 'A', day(300, 1), 'l1'), ev('z', 'Z', day(600, 1), 'l1')]
        const { wrapper } = await mountView()
        const before = axisShift(wrapper)
        await wrapper.find('.nl-btn--primary').trigger('click')
        await flushPromises()
        expect(axisShift(wrapper)).toBe(before)

        await setDate('450')
        expect(previewCentre(wrapper)).toBeCloseTo(300, 0)
        const moved = axisShift(wrapper)
        expect(moved).not.toBe(before)

        await setDate('480')
        expect(previewCentre(wrapper)).toBeCloseTo(300, 0)
        expect(axisShift(wrapper)).not.toBe(moved)
        wrapper.unmount()
      } finally {
        width.mockRestore()
      }
    })

    it('does not move the window when a drag creates an event', async () => {
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
      try {
        events = [ev('a', 'A', day(300, 1), 'l1'), ev('z', 'Z', day(600, 1), 'l1')]
        const { wrapper } = await mountView()
        stubTracks()
        const before = axisShift(wrapper)
        const track = wrapper.find('[data-lane-key="l1"]')
        await fire(track, 'pointerdown', 240)
        await fire(track, 'pointermove', 600)
        await fire(track, 'pointerup', 600)
        await flushPromises()
        expect(inspector().find('.tef').exists()).toBe(true)
        expect(axisShift(wrapper)).toBe(before)
        wrapper.unmount()
      } finally {
        width.mockRestore()
      }
    })

    it('does not move the window again when the event is saved', async () => {
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
      try {
        const created = ev('new', '倉庫之夜', day(450, 3, 14), 'l1')
        vi.mocked(createEvent).mockResolvedValueOnce(created.event)
        events = [ev('a', 'A', day(300, 1), 'l1'), ev('z', 'Z', day(600, 1), 'l1')]
        const { wrapper } = await mountView()
        await wrapper.find('.nl-btn--primary').trigger('click')
        await (await dataField('.tef input[type="text"]')).setValue('倉庫之夜')
        await setDate('450')
        const before = axisShift(wrapper)
        events = [...events, created]
        await inspector().find('.tef').trigger('submit')
        await flushPromises()
        expect(createEvent).toHaveBeenCalled()
        expect(axisShift(wrapper)).toBe(before)
        wrapper.unmount()
      } finally {
        width.mockRestore()
      }
    })
  })

  it('schedules an unscheduled event by dropping its chip on a lane', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('u', '舊塔的火', null, null)]
    const { wrapper } = await mountView()
    stubTracks()
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text() === '舊塔的火')!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledWith(
      'u',
      expect.objectContaining({
        laneId: 'l1',
        start: { year: 416, month: 1, day: 1, hour: 0 },
        end: null,
        precision: 'year',
      }),
    )
    expect(inspector().find('.tlv__inspector').exists()).toBe(false)
  })

  it('reports a drop\'s shifts in one notice and selects the first blocked event', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l1'), ev('u', '舊塔的火', null, null)]
    vi.mocked(updateEvent).mockResolvedValueOnce({ ...ev('u', '舊塔的火', day(416, 1), 'l1').event, moved: ['a'], blocked: ['b'] })
    const { wrapper } = await mountView()
    stubTracks()
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text() === '舊塔的火')!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('1 個事件已位移')
    expect(useToastStore().current?.text).toContain('1 個事件未能位移')
    expect(wrapper.find('[data-event-id="b"]').attributes('aria-pressed')).toBe('true')
  })

  it('marks every blocked event, and clears the marks when the selection moves elsewhere', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l1'), ev('c', 'C', day(417, 1), 'l1'), ev('u', '舊塔的火', null, null)]
    vi.mocked(updateEvent).mockResolvedValueOnce({ ...ev('u', '舊塔的火', day(416, 1), 'l1').event, moved: [], blocked: ['b', 'c'] })
    const { wrapper } = await mountView()
    stubTracks()
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text() === '舊塔的火')!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    await flushPromises()
    expect(wrapper.findAll('.tlv__ev--blocked').map((el) => el.attributes('data-event-id'))).toEqual(['b', 'c'])
    await wrapper.find('[data-event-id="a"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.tlv__ev--blocked')).toHaveLength(0)
  })

  it('refuses to drop an unscheduled event on a lane of another calendar, with one message and no write', async () => {
    vi.mocked(listLanes).mockResolvedValue([{ rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }])
    events = [ev('u', '舊塔的火', null, null)]
    const { wrapper } = await mountView()
    stubOnlyLane('l1')
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text() === '舊塔的火')!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    await flushPromises()

    expect(updateEvent).not.toHaveBeenCalled()
    expect(useToastStore().current?.text).toContain('事件的曆法必須與軌道相同')
  })

  it('refuses to override an inherited unscheduled event onto a lane of another calendar', async () => {
    vi.mocked(listLanes).mockResolvedValue([{ rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }])
    events = [ev('g', '群組的誓言', null, null, 'group')]
    const { wrapper } = await mountView()
    stubOnlyLane('l1')
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text().startsWith('群組的誓言'))!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    await flushPromises()

    expect(applyEventOverrides).not.toHaveBeenCalled()
    expect(useToastStore().current?.text).toContain('事件的曆法必須與軌道相同')
  })

  it('schedules an inherited unscheduled event by overriding its date and lane', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('g', '群組的誓言', null, null, 'group')]
    const { wrapper } = await mountView()
    stubTracks()
    const chip = wrapper.findAll('.tlv__tray .nl-tag').find((b) => b.text().startsWith('群組的誓言'))!
    await fire(chip, 'pointerdown', 10)
    await fire(chip, 'pointermove', 300)
    await fire(chip, 'pointerup', 300)
    expect(updateEvent).not.toHaveBeenCalled()
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith(
      'g',
      { start: { year: 416, month: 1, day: 1, hour: 0 }, end: null, precision: 'year', laneId: 'l1' },
      [],
    )
  })

  it('deletes an own event after confirmation', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    const confirm = useConfirmStore()
    await wrapper.find('.tlv__ev').trigger('click')
    const remove = inspector().findAll('.tef button').find((b) => b.text().includes('刪除'))!
    await remove.trigger('click')
    await flushPromises()
    expect(deleteEvent).not.toHaveBeenCalled()
    confirm.answer(true)
    await flushPromises()
    expect(deleteEvent).toHaveBeenCalledWith('a')
  })

  it('offers no delete for an inherited event in a project', async () => {
    events = [ev('g', '群組事件', day(415, 1), 'l1', 'group')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    expect(inspector().find('.tlv__inspector').exists()).toBe(true)
    expect(inspector().findAll('.tef button').some((b) => b.text().includes('刪除'))).toBe(false)
  })

  it('opens the event location in the database for the project or the group', async () => {
    events = [{ ...ev('a', 'A', day(415, 1), 'l1'), event: { ...ev('a', 'A', day(415, 1), 'l1').event, locationEntryId: 'e1' } }]
    vi.mocked(listEntries).mockResolvedValue([{ id: 'e1', typeId: 't-place', name: '灰港' } as Awaited<ReturnType<typeof listEntries>>[number]])
    const project = await mountView('project')
    await project.wrapper.find('.tlv__ev').trigger('click')
    expect(inspector().find('.tef__goto a').attributes('href')).toBe('/db/t-place/e1')
    expect(inspector().find('.tef__goto a').text()).toContain('前往事件地點條目')
    project.wrapper.unmount()
    const group = await mountView('group')
    await group.wrapper.find('.tlv__ev').trigger('click')
    expect(inspector().find('.tef__goto a').attributes('href')).toBe('/group/db/t-place/e1')
  })

  it('names the place row in the summary by the place field as the author renamed it', async () => {
    localStorage.setItem('timelinePanelDesignV1', 'summary')
    events = [{ ...ev('a', 'A', day(415, 1), 'l1'), event: { ...ev('a', 'A', day(415, 1), 'l1').event, locationEntryId: 'e1' } }]
    vi.mocked(listEntries).mockResolvedValue([{ id: 'e1', typeId: 't-place', name: '灰港' } as Awaited<ReturnType<typeof listEntries>>[number]])
    vi.mocked(listTypes).mockResolvedValue([{ entryType: { id: 't-event', systemKey: 'event' }, source: 'own' } as Awaited<ReturnType<typeof listTypes>>[number]])
    vi.mocked(listSlots).mockResolvedValue([{ id: 's1', systemKey: 'place', name: '場所' } as Awaited<ReturnType<typeof listSlots>>[number]])
    try {
      const { wrapper } = await mountView()
      await wrapper.find('.tlv__ev').trigger('click')
      expect(inspector().find('a.tef__row').text()).toContain('場所')
      expect(inspector().find('a.tef__row').text()).toContain('灰港')
    } finally {
      localStorage.removeItem('timelinePanelDesignV1')
    }
  })

  it('hides the database link when the event has no location entry', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    expect(inspector().find('.tef__goto a').exists()).toBe(false)
  })

  it('reports the counts in the page caption', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(416, 1), 'l1', 'group'), ev('u', 'U', null, null)]
    const { wrapper } = await mountView('project', 'attached')
    const caption = wrapper.find('.tlv__caption').text()
    expect(caption).toContain('3 事件')
    expect(caption).toContain('1 未排程')
    expect(caption).not.toContain('群組事件')
  })
})

describe('TimelineView origin icons and legend', () => {
  const origins = (wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }) =>
    wrapper.findAll('.tlv__ev .tlo').map((icon) => icon.find('.tlo__sr').text())
  const eventIcons = (wrapper: { find: (selector: string) => DOMWrapper<Element> }, id: string) =>
    wrapper.find(`[data-event-id="${id}"]`).findAll('.tlo')
  const projectEvents = (): EffectiveEvent[] => [
    ev('own', '自有', day(415, 1), 'l1'),
    ev('inh', '繼承', day(416, 1), 'l1', 'group'),
    ev('ovr', '覆寫', day(417, 1), 'l1', 'overridden', ['title']),
  ]

  it('places the legend in the header above the rails, with one entry per origin', async () => {
    events = projectEvents()
    const { wrapper } = await mountView('project', 'attached')
    const legend = wrapper.find('.tlv__head .tlv__legend')
    expect(legend.exists()).toBe(true)
    expect(legend.element.compareDocumentPosition(wrapper.find('.tlv__body').element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.findAll('.tll__item').map((item) => item.text())).toEqual(['覆寫 Overridden', '繼承 Inherited', '專案 Project'])
  })

  it('hides the legend for a project without a group and in a group window', async () => {
    events = projectEvents()
    expect((await mountView('project')).wrapper.find('.tlv__legend').exists()).toBe(false)
    expect((await mountView('group')).wrapper.find('.tlv__legend').exists()).toBe(false)
  })

  it('shows exactly one icon per event, by priority, in a project with a group', async () => {
    events = projectEvents()
    const { wrapper } = await mountView('project', 'attached')
    expect(eventIcons(wrapper, 'own').map((icon) => icon.find('.tlo__sr').text())).toEqual(['專案 Project'])
    expect(eventIcons(wrapper, 'inh').map((icon) => icon.find('.tlo__sr').text())).toEqual(['繼承 Inherited'])
    expect(eventIcons(wrapper, 'ovr').map((icon) => icon.find('.tlo__sr').text())).toEqual(['覆寫 Overridden'])
    expect(origins(wrapper)).toHaveLength(3)
  })

  it('shows no origin icon on own events in a group window or in a project without a group', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    expect(origins((await mountView('group')).wrapper)).toEqual([])
    expect(origins((await mountView('project')).wrapper)).toEqual([])
  })

  it('applies the same single-icon rule in the list and the table', async () => {
    events = projectEvents()
    const { wrapper } = await mountView('project', 'attached')
    const modeButton = (text: string) => wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith(text))!
    await modeButton('清單').trigger('click')
    expect(wrapper.findAll('.tel__origin').map((o) => o.find('.tlo__text').text())).toEqual(['專案 Project', '繼承 Inherited', '覆寫 Overridden'])
    expect(wrapper.findAll('.tel__row').map((row) => row.findAll('.tlo').length)).toEqual([1, 1, 1])
    await modeButton('表格').trigger('click')
    expect(wrapper.findAll('.tel__table .tlo')).toHaveLength(3)
  })

  it('shows the origin icon on unscheduled chips too', async () => {
    events = [ev('u', 'U', null, null, 'group')]
    const { wrapper } = await mountView('project', 'attached')
    expect(wrapper.findAll('.tlv__tray .tlo')).toHaveLength(1)
    expect(wrapper.find('.tlv__tray .tlo__sr').text()).toBe('繼承 Inherited')
  })
})

describe('TimelineView draft ghost', () => {
  const ghosts = (wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }) => wrapper.findAll('.tlv__draft')
  const ghostLane = (ghost: DOMWrapper<Element>) =>
    ghost.element.parentElement!.querySelector('[data-lane-key]')!.getAttribute('data-lane-key')
  const ghostWidth = (ghost: DOMWrapper<Element>) => parseFloat((ghost.element as HTMLElement).style.width)
  const openCreate = async (wrapper: Awaited<ReturnType<typeof mountView>>['wrapper']) => {
    await wrapper.find('.nl-btn--primary').trigger('click')
    await flushPromises()
  }
  /** Changes the open event's title, which puts its draft on the axis. */
  const openEditor = async () => {
    await (await dataField('.tef input[type="text"]')).setValue('A2')
    await flushPromises()
  }

  it('draws no ghost while the panel is closed', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(ghosts(wrapper)).toHaveLength(0)
  })

  it('draws the ghost only once the schedule is valid, and reports no error', async () => {
    const { wrapper, pushError } = await mountView()
    await openCreate(wrapper)
    expect(ghosts(wrapper)).toHaveLength(0)

    await setPart(0, 'year', '417')
    expect(ghosts(wrapper)).toHaveLength(1)
    expect(ghosts(wrapper)[0].text()).toContain('新事件')

    expect(ghosts(wrapper)).toHaveLength(1)
    expect(pushError).not.toHaveBeenCalled()
  })

  it('updates live with the title and the end date, and clears when the end is before the start', async () => {
    const { wrapper } = await mountView()
    await openCreate(wrapper)
    await setPart(0, 'year', '417')
    await (await dataField('.tef input[type="text"]')).setValue('倉庫之夜')
    expect(ghosts(wrapper)[0].text()).toBe('倉庫之夜')
    expect(ghosts(wrapper)[0].classes()).toContain('tlv__draft--point')

    await setPart(1, 'year', '420')
    expect(ghosts(wrapper)[0].classes()).toContain('tlv__draft--range')
    const narrow = ghostWidth(ghosts(wrapper)[0])
    await setPart(1, 'year', '422')
    expect(ghostWidth(ghosts(wrapper)[0])).toBeGreaterThan(narrow)

    await setPart(1, 'year', '416')
    expect(ghosts(wrapper)).toHaveLength(0)
  })

  it('draws on the chosen lane, and on the unassigned rail while none is set', async () => {
    const { wrapper } = await mountView()
    await openCreate(wrapper)
    await setPart(0, 'year', '417')
    expect(ghostLane(ghosts(wrapper)[0])).toBe(NO_LANE)

    await (await dataField('select[id$="-lane"]')).setValue('l2')
    expect(ghosts(wrapper)).toHaveLength(1)
    expect(ghostLane(ghosts(wrapper)[0])).toBe('l2')
  })

  it('sits on the row under an unassigned event it clashes with', async () => {
    events = [ev('a', 'A', day(417, 3, 14), null)]
    const { wrapper } = await mountView()
    await openCreate(wrapper)
    await setPart(0, 'year', '417')
    await setPart(0, 'month', '3')
    await setPart(0, 'day', '14')
    expect((ghosts(wrapper)[0].element as HTMLElement).style.top).toBe(`${rowInset(DEFAULT_ROW_PITCH) + DEFAULT_ROW_PITCH + 4}px`)
  })

  it('has no precision control, and the ghost follows the typed year alone', async () => {
    const { wrapper } = await mountView()
    await openCreate(wrapper)
    const optionValues = inspector().findAll('select option').map((option) => option.attributes('value'))
    expect(optionValues).not.toContain('hour')
    await setPart(0, 'year', '417')
    expect(ghosts(wrapper)).toHaveLength(1)
  })

  it('centres a preview on its date, so it stays in view with no edge arrow', async () => {
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
    try {
      events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(425, 1), 'l1')]
      const { wrapper } = await mountView()
      await openCreate(wrapper)

      await setPart(0, 'year', '430')
      expect(ghosts(wrapper)).toHaveLength(1)
      expect(wrapper.findAll('.tlv__draft-edge')).toHaveLength(0)

      await setPart(0, 'year', '400')
      expect(ghosts(wrapper)).toHaveLength(1)
      expect(wrapper.findAll('.tlv__draft-edge')).toHaveLength(0)
    } finally {
      width.mockRestore()
    }
  })
  it('dims the original chip while its event is edited, and the ghost takes its place', async () => {
    events = [ev('a', 'A', day(415, 1, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-event-id="a"]').classes()).not.toContain('tlv__ev--ghosted')
    expect(ghosts(wrapper)).toHaveLength(0)

    await openEditor()
    expect(wrapper.find('[data-event-id="a"]').classes()).toContain('tlv__ev--ghosted')
    expect(ghosts(wrapper)).toHaveLength(1)
    expect(ghostLane(ghosts(wrapper)[0])).toBe('l1')
  })

  it('draws the edit ghost on the lane an own event sits on', async () => {
    events = [ev('a', 'A', day(415, 1, 1), 'l2')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await openEditor()
    expect(ghostLane(ghosts(wrapper)[0])).toBe('l2')
  })

  it('keeps the chip of an unchanged group event and draws no ghost for it', async () => {
    events = [ev('g', 'G', day(415, 1, 1), 'l2', 'group')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    expect(ghosts(wrapper)).toHaveLength(0)
    expect(wrapper.find('[data-event-id="g"]').classes()).not.toContain('tlv__ev--ghosted')
  })

  it('keeps the ghost out of the focus order, dragged by pointer only', async () => {
    const { wrapper } = await mountView()
    await openCreate(wrapper)
    await setPart(0, 'year', '417')
    const ghost = ghosts(wrapper)[0].element as HTMLElement
    expect(ghost.tagName).toBe('DIV')
    expect(ghost.hasAttribute('tabindex')).toBe(false)
    expect(ghost.querySelector('button, input, a')).toBeNull()

    const css = readFileSync(join(process.cwd(), 'src/components/timeline/TimelineBlock.vue'), 'utf8')
    expect(css).toMatch(/\.tlv__draft \{[^}]*cursor: grab/)
    expect(css).toMatch(/\.tlv__draft-edge \{[^}]*pointer-events: none/)
  })
})

describe('TimelineView inspector panel', () => {
  it('mounts the event panel into the shell inspector and removes it on close', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    expect(wrapper.find('.tef').exists()).toBe(false)
    expect(inspector().find('.tef__mode').text()).toContain('事件')

    await inspector().find('.tef').trigger('keydown.esc')
    await flushPromises()
    expect(document.querySelector('#shell-inspector .tef')).toBeNull()
  })

  it('removes the teleported panel when the view unmounts', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    expect(document.querySelector('#shell-inspector .tef')).not.toBeNull()

    wrapper.unmount()
    expect(document.querySelector('#shell-inspector .tef')).toBeNull()
  })

  it('leaves no aside in the page, so the timeline takes the full width', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    expect(wrapper.find('aside').exists()).toBe(false)
  })

  it('shows only a name field and save and cancel in lane mode', async () => {
    const { wrapper } = await mountView()
    await addLaneButton(wrapper).trigger('click')
    await flushPromises()

    expect(inspector().find('.tef').exists()).toBe(false)
    expect(inspector().findAll('.tlv__lane-field input')).toHaveLength(1)
    expect(inspector().find('.tlv__lane-field span').text()).toContain('名稱')
    expect(inspector().findAll('.tlv__lane-actions button').map((b) => b.text().split(' ')[0])).toEqual(['取消', '儲存'])
  })

  it('switches between the event form and the lane form, one at a time', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    expect(inspector().find('.tef__mode').text()).toContain('新增事件')

    await addLaneButton(wrapper).trigger('click')
    await flushPromises()
    expect(inspector().find('.tef').exists()).toBe(false)
    expect(inspector().find('.tlv__lane-add').exists()).toBe(true)

    await wrapper.findAll('button').find((b) => b.text().startsWith('新增事件'))!.trigger('click')
    await flushPromises()
    expect(inspector().find('.tlv__lane-add').exists()).toBe(false)
    expect(inspector().find('.tef__mode').text()).toContain('新增事件')
  })

  it('asks before an unsaved event draft is dropped for the lane form, and keeps it when refused', async () => {
    const { wrapper } = await mountView()
    await addNewEvent(wrapper)
    await (await dataField('.tef input[type="text"]')).setValue('草稿')
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)

    await addLaneButton(wrapper).trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(inspector().find('.tef input[type="text"]').element).toHaveProperty('value', '草稿')
    expect(inspector().find('.tlv__lane-add').exists()).toBe(false)

    confirm.mockResolvedValue(true)
    await addLaneButton(wrapper).trigger('click')
    await flushPromises()
    expect(inspector().find('.tlv__lane-add').exists()).toBe(true)
  })

  it('asks before a typed lane name is dropped for a new event', async () => {
    const { wrapper } = await mountView()
    await addLaneButton(wrapper).trigger('click')
    await inspector().find('.tlv__lane-add input').setValue('未存')
    const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)

    await wrapper.findAll('button').find((b) => b.text().startsWith('新增事件'))!.trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(inspector().find('.tlv__lane-add').exists()).toBe(true)
  })

  it('blocks a lane name that is already taken, before any request', async () => {
    const { wrapper, push } = await mountView()
    await addLaneButton(wrapper).trigger('click')
    const input = inspector().find('.tlv__lane-add input')
    await input.setValue(' 主線 ')
    await inspector().find('.tlv__lane-add').trigger('submit')
    await flushPromises()

    expect(createLane).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith(expect.stringContaining('軌道名稱已存在'), 'error')
    expect(input.attributes('aria-invalid')).toBe('true')
  })
})

/** Opens the create form from the header button. */
async function addNewEvent(wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }) {
  await wrapper.findAll('button').find((b) => b.text().startsWith('新增事件'))!.trigger('click')
  await flushPromises()
}

describe('timeline event list and row gap', () => {
  beforeEach(() => vi.mocked(getSetting).mockResolvedValue(null))

  it('lists every event, unscheduled ones included, in the shell sidebar', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', null, null)]
    const { wrapper } = await mountView()
    expect(document.querySelectorAll('#shell-sidebar .tls__row')).toHaveLength(2)
    wrapper.unmount()
  })

  it('opens the panel for the event picked in the list', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    document.querySelector<HTMLElement>('#shell-sidebar .tls__row')!.click()
    await flushPromises()
    expect(document.querySelector('#shell-inspector .tlv__inspector')).not.toBeNull()
    wrapper.unmount()
  })

  it('scrolls the window toward a scheduled event picked in the list', async () => {
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
    try {
      events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(440, 1), 'l1')]
      const { wrapper } = await mountView()
      const before = firstTickLabel(wrapper)
      document.querySelectorAll<HTMLElement>('#shell-sidebar .tls__row')[1]!.click()
      await flushPromises()
      expect(firstTickLabel(wrapper)).not.toBe(before)
      wrapper.unmount()
    } finally {
      width.mockRestore()
    }
  })

  it('stacks a second row 38px below the first by default, half a gap from the lane top', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect((wrapper.find('[data-event-id="b"]').element as HTMLElement).style.top).toBe('47px')
    wrapper.unmount()
  })

  it('stacks a second row at the saved row pitch', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGapV4' ? '14' : '72'))
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    expect((wrapper.find('[data-event-id="b"]').element as HTMLElement).style.top).toBe('53px')
    expect((wrapper.find('[data-lane-key="l1"]').element as HTMLElement).style.height).toBe('92px')
    wrapper.unmount()
  })
})

describe('TimelineView same-lane arrows', () => {
  const laneButton = (wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }, name: string) =>
    wrapper.findAll('.tlv__nav button').find((b) => b.attributes('aria-label')?.startsWith(name))!
  const pressedId = (wrapper: { findAll: (selector: string) => DOMWrapper<Element>[] }) =>
    wrapper.findAll('.tlv__ev').find((el) => el.attributes('aria-pressed') === 'true')?.attributes('data-event-id')

  it('goes to the nearest event off screen on any lane while nothing is selected', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(420, 1), 'l2')]
    const { wrapper } = await mountView()
    const first = (name: string) => wrapper.findAll('.tlv__nav button').find((b) => b.attributes('aria-label')?.includes(name))!
    expect(first('畫面左側最近的事件').attributes('title')).toContain('畫面左側最近的事件')
    expect(first('畫面左側最近的事件').attributes('disabled')).toBeDefined()
  })

  it('selects and reveals the neighbour on the same lane, skipping other lanes', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('x', 'X', day(416, 1), 'l2'), ev('b', 'B', day(420, 1), 'l1'), ev('c', 'C', day(430, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev[data-event-id="a"]').trigger('click')
    await flushPromises()
    expect(laneButton(wrapper, '上一個同軌事件').attributes('disabled')).toBeDefined()

    const before = firstTickLabel(wrapper)
    await laneButton(wrapper, '下一個同軌事件').trigger('click')
    await flushPromises()
    expect(pressedId(wrapper)).toBe('b')
    expect(inspector().find('.tef__mode').text()).toContain('事件')
    expect(firstTickLabel(wrapper)).not.toBe(before)

    await laneButton(wrapper, '上一個同軌事件').trigger('click')
    await flushPromises()
    expect(pressedId(wrapper)).toBe('a')
  })

  it('moves to the same-lane neighbour on a non-Gregorian block with sync on', async () => {
    const thirteen: EffectiveRuleset = {
      id: 'rs-13', name: 'Thirteen', hoursPerDay: 20, minutesPerHour: 60, leap: 'none', origin: 'project', offsetHours: 0,
      yearHours: 13 * 28 * 20, months: Array.from({ length: 13 }, (_, i) => ({ name: `${i + 1}月`, days: 28 })),
    }
    // The Gregorian block keeps a lane of its own, so it stays open beside the other.
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'rs-13', id: 'l13', name: '月軌', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const onMoon = (item: EffectiveEvent) => ({ ...item, event: { ...item.event, rulesetId: 'rs-13' } })
    events = [onMoon(ev('a', 'A', day(417, 1, 5), 'l13')), onMoon(ev('b', 'B', day(417, 2, 5), 'l13'))]
    const { wrapper } = await mountView('project', null, [gregorianCalendar, thirteen])
    await wrapper.find('.tlv__ev[data-event-id="a"]').trigger('click')
    await flushPromises()
    const block = wrapper.findAll('.tlv__row--axis').find((row) => row.find('.tlv__calendar').text() === 'Thirteen')!
    expect(laneButton(block, '下一個同軌事件').attributes('disabled')).toBeUndefined()
    const gregorian = wrapper.findAll('.tlv__row--axis').find((row) => row.find('.tlv__calendar').text() === '公曆 Gregorian')!
    expect(laneButton(gregorian, '下一個同軌事件').attributes('title')).toContain('此曆法')
  })

  it('disables the arrow that has no earlier or later event on the lane', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1'), ev('b', 'B', day(420, 1), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev[data-event-id="b"]').trigger('click')
    await flushPromises()
    expect(laneButton(wrapper, '下一個同軌事件').attributes('disabled')).toBeDefined()
    expect(laneButton(wrapper, '上一個同軌事件').attributes('disabled')).toBeUndefined()
  })
})

describe('TimelineView resize cursor', () => {
  const fireOn = async (target: DOMWrapper<Element>, type: string, clientX: number) => {
    target.element.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 10 }))
    await flushPromises()
  }

  afterEach(() => document.body.classList.remove('tlv-resizing'))

  it('marks the body while a border handle drags, and clears it when the drag ends', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1', 'own', [], day(420, 1))]
    const { wrapper } = await mountView()
    const handle = wrapper.find('.tlv__ev .tlv__handle--end')
    await fireOn(handle, 'pointerdown', 10)
    expect(document.body.classList.contains('tlv-resizing')).toBe(true)
    await fireOn(handle, 'pointermove', 60)
    expect(document.body.classList.contains('tlv-resizing')).toBe(true)
    await fireOn(handle, 'pointerup', 60)
    expect(document.body.classList.contains('tlv-resizing')).toBe(false)
  })

  it('clears the body mark when a resize is cancelled', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1', 'own', [], day(420, 1))]
    const { wrapper } = await mountView()
    const handle = wrapper.find('.tlv__ev .tlv__handle--start')
    await fireOn(handle, 'pointerdown', 10)
    await fireOn(handle, 'pointercancel', 10)
    expect(document.body.classList.contains('tlv-resizing')).toBe(false)
  })

  it('does not mark the body when an event body is moved', async () => {
    events = [ev('a', 'A', day(415, 1), 'l1')]
    const { wrapper } = await mountView()
    const body = wrapper.find('.tlv__ev')
    await fireOn(body, 'pointerdown', 10)
    await fireOn(body, 'pointermove', 60)
    expect(document.body.classList.contains('tlv-resizing')).toBe(false)
    await fireOn(body, 'pointerup', 60)
  })

  it('keeps ew-resize over the whole page while resizing, and grab on idle event bodies', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/timeline/TimelineBlock.vue'), 'utf8')
    expect(css).toMatch(/:global\(body\.tlv-resizing \*\)\s*\{[^}]*cursor: ew-resize/)
    expect(declarations('.tlv__ev')).toMatch(/cursor: grab/)
  })

  it('keeps the axis arrows inside the right edge', () => {
    expect(declarations('.tlv__head-nav')).toMatch(/padding-right: var\(--space-2\)/)
  })
})

describe('TimelineView on a non-Gregorian calendar', () => {
  const thirteenMonths: EffectiveRuleset = {
    id: 'rs-13',
    name: '十三月 Thirteen Moons',
    hoursPerDay: 20,
    minutesPerHour: 60,
    leap: 'none',
    origin: 'project',
    offsetHours: 0,
    yearHours: 13 * 28 * 20,
    months: Array.from({ length: 13 }, (_, i) => ({ name: `${i + 1}月`, days: 28 })),
  }
  const moonLane = { rulesetId: 'rs-13', id: 'l13', name: '月軌', sort: 2, shape: 'circle' as const, color: null, origin: 'own' as const }
  const mountThirteen = () => mountView('project', null, [gregorianCalendar, thirteenMonths])

  /** A render or handler error that Vue only logs still fails the test, as does one that throws. */
  async function noErrors(run: () => Promise<void>) {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await run()
      expect(logged).not.toHaveBeenCalled()
    } finally {
      logged.mockRestore()
    }
  }

  beforeEach(() => {
    vi.mocked(listLanes).mockResolvedValue([{ rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }, moonLane])
    const moon = ev('m13', '第十三月', day(417, 13, 5), 'l13')
    events = [{ ...moon, event: { ...moon.event, rulesetId: 'rs-13' } }]
  })

  it('lays out and renders the view without an error', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      expect(wrapper.find('[data-lane-key="l13"]').exists()).toBe(true)
    })
  })

  it('draws the ghost in the 13-month block only, and creates it on that calendar', async () => {
    await noErrors(async () => {
      const { wrapper, pushError } = await mountThirteen()
      await wrapper.find('.nl-btn--primary').trigger('click')
      await flushPromises()
      await (await dataField('select[id$="-calendar"]')).setValue('rs-13')
      await setPart(0, 'year', 417)
      await setPart(0, 'month', 12, 13)
      await setPart(0, 'day', 5)
      const ghost = wrapper.find('.tlv__draft')
      expect(ghost.exists()).toBe(true)
      expect(ghost.element.closest('.tlv__scroll')!.querySelector('[data-lane-key="l13"]')).not.toBeNull()
      expect(pushError).not.toHaveBeenCalled()

      await (await dataField('.tef input[type="text"]')).setValue('新月')
      await inspector().find('.tef').trigger('submit')
      await flushPromises()
      expect(createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: '新月', rulesetId: 'rs-13', start: { year: 417, month: 12, day: 5, hour: null } }),
      )
    })
  })

  it('keeps the event in the sidebar list, filters it by calendar, and opens it', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      const rows = () => document.querySelectorAll('#shell-sidebar .tls__row')
      expect(rows()).toHaveLength(1)
      const calendarFilter = document.querySelector<HTMLSelectElement>('#shell-sidebar select[aria-label^="曆法"]')!
      calendarFilter.value = 'gregorian'
      calendarFilter.dispatchEvent(new Event('change'))
      await flushPromises()
      expect(rows()).toHaveLength(0)
      calendarFilter.value = 'rs-13'
      calendarFilter.dispatchEvent(new Event('change'))
      await flushPromises()
      rows()[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()
      expect(inspector().find('.tef').exists()).toBe(true)
      wrapper.unmount()
    })
  })

  it('drags the event on its own calendar, and saves it on that calendar', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        left: 0, top: 0, right: 2000, bottom: 200, width: 2000, height: 200, x: 0, y: 0, toJSON: () => ({}),
      } as DOMRect)
      const chip = wrapper.find('[data-lane-key="l13"] .tlv__ev')
      for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const) {
        chip.element.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: type === 'pointermove' ? 600 : 240, clientY: 10 }))
        await flushPromises()
      }
      expect(updateEvent).toHaveBeenCalledWith('m13', expect.objectContaining({ rulesetId: 'rs-13' }))
    })
  })

  it('moves the event with Alt+arrow on its own calendar', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      await wrapper.find('[data-lane-key="l13"] .tlv__ev').trigger('keydown', { key: 'ArrowRight', altKey: true })
      await flushPromises()
      expect(updateEvent).toHaveBeenCalledWith('m13', expect.objectContaining({ rulesetId: 'rs-13' }))
    })
  })

  it('puts the calendar name on the arrow row, the arrows over the track, with smaller buttons', async () => {
    const { wrapper } = await mountThirteen()
    const head = wrapper.find('.tlv__axis-head')
    expect(head.find('.tlv__head-name .tlv__calendar').exists()).toBe(true)
    expect(head.findAll('.tlv__head-nav > .tlv__nav')).toHaveLength(2)
    const arrows = wrapper.findAll('.tlv__nav button')
    expect(arrows).toHaveLength(8)
    expect(arrows.every((b) => b.classes('nl-btn--xs'))).toBe(true)
  })

  it('shows one block per calendar with its name, and a count only where there are events', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      expect(wrapper.findAll('.tlv__calendar').map((n) => n.text())).toEqual(['公曆 Gregorian', '十三月 Thirteen Moons'])
      expect(wrapper.findAll('.tlv__caption').map((n) => n.text())).toEqual([expect.stringContaining('1 事件 · 0 未排程')])
    })
  })

  it('folds a calendar that has neither lanes nor events of its own', async () => {
    await noErrors(async () => {
      vi.mocked(listLanes).mockResolvedValue([moonLane])
      const { wrapper } = await mountThirteen()
      expect(wrapper.find('.tlv__folded-block .tlv__calendar').text()).toBe('公曆 Gregorian')
      expect(wrapper.findAll('.tlv__scroll .tlv__calendar').map((n) => n.text())).toEqual(['十三月 Thirteen Moons'])
    })
  })

  it('keeps the sync box checked by default and saves a change for this project', async () => {
    await noErrors(async () => {
      const { wrapper } = await mountThirteen()
      const box = wrapper.find('.tlv__sync input').element as HTMLInputElement
      expect(box.checked).toBe(true)
      await wrapper.find('.tlv__sync input').setValue(false)
      await flushPromises()
      expect(setSetting).toHaveBeenCalledWith('timelineSync.p1', 'false')
    })
  })

  it('pans the other block with sync on, and leaves it alone with sync off', async () => {
    await noErrors(async () => {
      events = [ev('g1', '公曆事件', day(415, 1), 'l1'), ...events]
      const { wrapper } = await mountThirteen()
      const axes = () => wrapper.findAll('.tlv__track--axis').map((t) => t.find('.tlv__tick').text())
      const forward = () => wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('往後 1 年'))!
      const [gregorianBefore, lunarBefore] = axes()
      await forward().trigger('click')
      await flushPromises()
      const [gregorian, lunar] = axes()
      expect(gregorian).not.toBe(gregorianBefore)
      expect(lunar).not.toBe(lunarBefore)

      await wrapper.find('.tlv__sync input').setValue(false)
      await flushPromises()
      const synced = axes()
      await forward().trigger('click')
      await flushPromises()
      expect(axes()[1]).toBe(synced[1])
      expect(axes()[0]).not.toBe(synced[0])
    })
  })

  it('refuses a keyboard lane move into another calendar block with one message and no write', async () => {
    events = [ev('g1', '公曆事件', day(415, 1), 'l1'), { ...events[0]!, event: { ...events[0]!.event, rulesetId: 'rs-13' } }]
    const { wrapper } = await mountThirteen()
    const push = vi.spyOn(useToastStore(), 'push')
    await wrapper.find('[data-event-id="g1"]').trigger('keydown', { key: 'ArrowDown', altKey: true })
    await flushPromises()
    expect(updateEvent).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith(expect.stringContaining('事件的曆法必須與軌道相同'), 'error')
  })

  it('names each calendar in the sidebar filter', async () => {
    await noErrors(async () => {
      await mountThirteen()
      const option = document.querySelector('#shell-sidebar select[aria-label^="曆法"] option[value="rs-13"]')
      expect(option?.textContent).toBe('十三月 Thirteen Moons')
    })
  })

  it('keeps the timeline panel from scrolling sideways and its blocks inside it', () => {
    const css = readFileSync(join(process.cwd(), 'src/views/TimelineView.vue'), 'utf8')
    expect(css).toMatch(/\.tlv__inspector \{[^}]*overflow-x: hidden/)
    expect(css).toMatch(/\.tlv__inspector \{[^}]*min-width: 0/)
    expect(css).toMatch(/\.tlv__inspector > \* \{[^}]*max-width: 100%[^}]*min-width: 0[^}]*box-sizing: border-box/)
  })
})
