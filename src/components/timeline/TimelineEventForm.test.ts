import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import TimelineEventForm from './TimelineEventForm.vue'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import { emptyDraft } from '@/timeline/draft'
import { useCalendarStore } from '@/stores/calendar'
import { contrastRatio } from '@/db/entityVisual'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import formSource from './TimelineEventForm.vue?raw'

const tokensSource = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

const gregorian: EffectiveRuleset = {
  offsetHours: 0,
  yearHours: 0,
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  leap: 'gregorian',
  origin: 'builtin',
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
}

const moon: EffectiveRuleset = {
  ...gregorian,
  id: 'moon',
  name: '月曆 Moon',
  hoursPerDay: 20,
  leap: 'none',
  origin: 'project',
  months: [{ name: 'Moon', days: 30 }, { name: 'Sun', days: 10 }],
}

function mountForm(
  mode: 'create' | 'edit' | 'view' = 'create',
  draft = emptyDraft(),
  entryPath: string | null = null,
  options: { dockTo?: HTMLElement; slots?: Record<string, string>; dirty?: boolean; place?: { name: string; path: string } } = {},
) {
  return mount(TimelineEventForm, {
    slots: options.slots,
    global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
    props: {
      dockTo: options.dockTo ?? null,
      dirty: options.dirty ?? false,
      place: options.place ?? null,
      draft,
      mode,
      entryPath,
      lanes: [
        { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
        { rulesetId: 'moon', id: 'l2', name: '月線', sort: 1, shape: 'circle', color: null, origin: 'own' },
      ],
      inherited: false,
      overridden: [],
      invalidField: null,
      deletable: false,
    },
  })
}

/** Opens one of the panel's tabs by its Chinese name. */
async function openTab(wrapper: { findAll: (selector: string) => { text: () => string; trigger: (event: string) => Promise<void> }[] }, name: '資料' | '連結' | '時間') {
  await wrapper.findAll('[role="tab"]').find((t) => t.text().startsWith(name))!.trigger('click')
}

/** The year stepper of a side: the first button of its year field is the back-1000 jump, the last forward-1000. */
function yearJump(wrapper: ReturnType<typeof mountForm>, side: 0 | 1, text: string) {
  return wrapper.findAll('.vdr__side')[side].findAll('button').find((b) => b.text() === text)!
}

describe('TimelineEventForm', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useCalendarStore().rulesets = [gregorian, moon]
  })

  it('shows the marker of the chosen lane beside the lane select', async () => {
    expect(mountForm('edit').find('.tef__lane svg').exists()).toBe(false)
    const wrapper = mountForm('edit', { ...emptyDraft(), laneId: 'l1' })
    expect(wrapper.find('.tef__lane circle').exists()).toBe(true)
    await wrapper.setProps({ lanes: [{ rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'hexagon', color: '#a1b2c3', origin: 'own' }] })
    expect(wrapper.find('.tef__lane polygon').exists()).toBe(true)
  })


  it('offers the no-lane choice first, beside the lanes of its calendar', () => {
    const lane = mountForm().findAll('select').find((s) => s.find('option').text().includes('No lane'))!
    expect(lane.findAll('option').map((o) => (o.element as HTMLOptionElement).value)).toEqual(['', 'l1'])
    expect(lane.find('option').text()).toBe('未分軌 No lane')
  })


  it('shows the keyboard hint and no draft badge when creating', () => {
    const wrapper = mountForm('create')
    expect(wrapper.find('.nl-tag').exists()).toBe(false)
    expect(wrapper.find('.tef__hint').text()).toContain('Enter 建立 · Esc 取消')
  })


  it('shows no keyboard hint when editing', () => {
    expect(mountForm('edit').find('.tef__hint').exists()).toBe(false)
  })


  it('has no participant, scene or description field', () => {
    const wrapper = mountForm('edit')
    expect(wrapper.find('.tef__chips').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('對應稿件')
  })


  it('opens the event entry, which holds its other fields, from a button pinned under the tabs', async () => {
    const wrapper = mountForm('edit', emptyDraft(), '/db/character/e1')
    const goto = wrapper.get('.tef__goto')
    expect([...wrapper.element.children].indexOf(goto.element)).toBe(wrapper.element.children.length - 1)
    const links = goto.findAll('.tef__link')
    expect(links.map((l) => l.text())).toEqual(['前往事件條目 Go to event entry'])
    await links[0]!.trigger('click')
    expect(wrapper.emitted('entry')).toHaveLength(1)
  })

  it('shows Save and Cancel only once the draft changes, and always when creating', async () => {
    const wrapper = mountForm('edit')
    expect(wrapper.find('.tef__foot').exists()).toBe(false)
    await wrapper.setProps({ dirty: true })
    expect(wrapper.find('.tef__foot').exists()).toBe(true)
    expect(mountForm('create').find('.tef__foot').exists()).toBe(true)
  })


  it('shows no entry button without an entry, or while creating', () => {
    expect(mountForm('edit').find('.tef__goto').exists()).toBe(false)
    expect(mountForm('create', emptyDraft(), '/db/character/e1').find('.tef__goto').exists()).toBe(false)
  })


  it('gives every action button in the head and foot rows one size and no inline width', () => {
    for (const mode of ['create', 'edit'] as const) {
      const wrapper = mountForm(mode, emptyDraft(), '/db/character/e1', { dirty: true })
      const buttons = wrapper.findAll('.tef__head button, .tef__foot button')
      expect(buttons.length).toBeGreaterThan(0)
      for (const button of buttons) {
        expect(button.classes()).toContain('nl-btn--sm')
        expect(button.attributes('style')).toBeUndefined()
      }
    }
    expect(formSource).toMatch(/\.tef__head \.nl-btn \{[^}]*min-width: 76px/)
    expect(formSource).toMatch(/\.tef__foot \.nl-btn \{[^}]*min-width: 96px/)
  })


  it('paints the delete button with the danger token', () => {
    const wrapper = mountForm('view')
    expect(formSource).toMatch(/\.tef__delete\s*\{\s*color:\s*var\(--danger\)/)
    const deletable = mount(TimelineEventForm, {
      props: { ...wrapper.props(), deletable: true },
    })
    expect(deletable.find('.tef__delete').exists()).toBe(true)
  })


  it('keeps the danger text at 4.5:1 or better on every surface in both themes', () => {
    const block = (selector: RegExp) => tokensSource.match(selector)?.[1] ?? ''
    const light = block(/:root, \[data-theme="light"\] \{([^}]*)\}/)
    const dark = block(/\[data-theme="dark"\] \{([^}]*)\}/)
    for (const theme of [light, dark]) {
      const token = (name: string) => theme.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))![1]
      for (const surface of ['surface-0', 'surface-1', 'surface-2', 'surface-3']) {
        expect(contrastRatio(token('danger'), token(surface))).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('has a Data, a Links and a Time tab, and opens on Data', () => {
    const wrapper = mountForm('edit')
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(['資料 Data', '連結 Links', '時間 Time'])
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('資料 Data')
    expect(wrapper.find('.vdr').exists()).toBe(false)
  })

  it('shows the dates as text on the Data tab', () => {
    const draft = emptyDraft()
    draft.start = { year: 417, month: 3, day: 2, hour: null }
    const wrapper = mountForm('edit', draft)
    expect(wrapper.findAll('.tef__when dd').map((d) => d.text())).toEqual(['Y417-03-02', '—'])
  })

  it('dims the Links tab of a new event, which has nothing to link yet', async () => {
    const wrapper = mountForm('create', emptyDraft(), null, { slots: { links: '<p class="links">links</p>' } })
    const links = wrapper.findAll('[role="tab"]')[1]!
    expect(links.attributes('aria-disabled')).toBe('true')
    expect(links.attributes('title')).toContain('建立事件後')
    await links.trigger('click')
    expect(wrapper.find('.links').exists()).toBe(false)
  })

  it('shows the links slot on the Links tab', async () => {
    const wrapper = mountForm('edit', emptyDraft(), null, { slots: { links: '<p class="links">links</p>' } })
    await openTab(wrapper, '連結')
    expect(wrapper.find('.links').exists()).toBe(true)
    expect(wrapper.find('input[type="text"]').exists()).toBe(false)
  })

  it('stacks the start above the end on the Time tab, with the time between them', async () => {
    const draft = emptyDraft()
    draft.start = { year: 312, month: 3, day: 5, hour: null }
    draft.end = { year: 314, month: 5, day: 9, hour: null }
    const wrapper = mountForm('edit', draft)
    await openTab(wrapper, '時間')
    expect(wrapper.findAll('.vdr__caption').map((c) => c.text())).toEqual(['開始 Start', '結束 End'])
    const kids = [...wrapper.get('.vdr').element.children]
    const between = kids.indexOf(wrapper.get('.tef__elapsed').element)
    expect(kids.indexOf(wrapper.findAll('.vdr__side')[0]!.element)).toBeLessThan(between)
    expect(kids.indexOf(wrapper.findAll('.vdr__side')[1]!.element)).toBeGreaterThan(between)
    expect(wrapper.get('.tef__elapsed').text()).toContain('經過 2 年 2 個月 5 日')
    draft.end = { year: null, month: null, day: null, hour: null }
    await wrapper.setProps({ draft: { ...draft } })
    expect(wrapper.get('.tef__elapsed').text()).toContain('沒有結束時間')
  })

  it('opens the tab that holds a flagged field', async () => {
    const wrapper = mountForm('edit')
    await wrapper.setProps({ invalidField: 'end' })
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('時間 Time')
    await wrapper.setProps({ invalidField: 'title' })
    expect(wrapper.find('[role="tab"][aria-selected="true"]').text()).toBe('資料 Data')
  })

  it('lists the months of the calendar of the event', async () => {
    const draft = emptyDraft()
    const wrapper = mountForm('create', draft)
    await openTab(wrapper, '時間')
    expect(wrapper.findAll('svg.mw')[0].findAll('[role="radio"]')).toHaveLength(12)
    draft.rulesetId = 'moon'
    await wrapper.setProps({ draft: { ...draft } })
    expect(wrapper.findAll('svg.mw')[0].findAll('[role="radio"]')).toHaveLength(2)
  })

  it('writes a picked date into the draft in place and clears the precision', async () => {
    const draft = emptyDraft()
    draft.precision = 'day'
    const start = draft.start
    const wrapper = mountForm('create', draft)
    await openTab(wrapper, '時間')
    await yearJump(wrapper, 0, '+10').trigger('click')
    expect(draft.start).toBe(start)
    expect(draft.start.year).toBe(10)
    expect(draft.precision).toBeNull()
  })

  it('shows a stored date in the pickers', async () => {
    const draft = emptyDraft()
    draft.start = { year: 417, month: 3, day: 2, hour: 0 }
    const wrapper = mountForm('edit', draft)
    await openTab(wrapper, '時間')
    expect(wrapper.findAll('.vdr__side')[0].get('input').element.value).toBe('417')
  })

  it('takes the steppers out of the tab order, leaving the year and rulers of both sides once both are scheduled', async () => {
    const draft = emptyDraft()
    draft.start = { year: 417, month: 3, day: 2, hour: 0 }
    draft.end = { year: 417, month: 3, day: 9, hour: 0 }
    const wrapper = mountForm('create', draft)
    await openTab(wrapper, '時間')
    for (const button of wrapper.findAll('.vdr__side button')) expect(button.attributes('tabindex')).toBe('-1')
    const stops = wrapper.findAll('.tef__dates input:not([disabled]), .tef__dates [role="slider"][tabindex="0"]')
    expect(stops.filter((el) => el.isVisible())).toHaveLength(6)
  })

  it('locks the pickers of a view-only event', async () => {
    const wrapper = mountForm('view')
    await openTab(wrapper, '時間')
    expect(yearJump(wrapper, 0, '+1').attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('.tef__dates input').every((i) => i.attributes('disabled') !== undefined)).toBe(true)
  })

  it('loads the calendars on mount when none are loaded', () => {
    const store = useCalendarStore()
    store.rulesets = []
    const load = vi.spyOn(store, 'load').mockResolvedValue()
    mountForm()
    expect(load).toHaveBeenCalledOnce()
  })

  it('shows an end that is not valid as invalid, from the submit check', async () => {
    const wrapper = mountForm()
    await wrapper.setProps({ invalidField: 'end' })
    expect(wrapper.findAll('.vdr__side input')[1].attributes('aria-invalid')).toBe('true')
    expect(wrapper.findAll('.vdr__side input')[0].attributes('aria-invalid')).not.toBe('true')
  })

})

describe('TimelineEventForm calendar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useCalendarStore().rulesets = [gregorian, moon]
  })

  it('asks for a calendar when creating, prefilled from the draft', () => {
    const wrapper = mountForm('create', { ...emptyDraft(), rulesetId: 'moon' })
    const select = wrapper.find('select[id$="-calendar"]')
    expect((select.element as HTMLSelectElement).value).toBe('moon')
    expect(select.findAll('option').map((option) => option.text())).toEqual(['公曆 Gregorian', '月曆 Moon'])
  })

  it('has no calendar select when editing or viewing', () => {
    expect(mountForm('edit').find('select[id$="-calendar"]').exists()).toBe(false)
    expect(mountForm('view').find('select[id$="-calendar"]').exists()).toBe(false)
  })

  it('lists only the lanes of the chosen calendar, plus No lane', () => {
    const wrapper = mountForm('create', { ...emptyDraft(), rulesetId: 'moon' })
    const options = wrapper.find('select[id$="-lane"]').findAll('option').map((option) => option.text())
    expect(options).toEqual(['未分軌 No lane', '月線'])
  })

  it('moves the lane to No lane when the calendar changes away from it', async () => {
    const draft = emptyDraft('l1', 'gregorian')
    const wrapper = mountForm('create', draft)
    await wrapper.find('select[id$="-calendar"]').setValue('moon')
    expect(draft.rulesetId).toBe('moon')
    expect(draft.laneId).toBeNull()
  })

  it('keeps the lane when the calendar does not change', async () => {
    const draft = emptyDraft('l1', 'gregorian')
    const wrapper = mountForm('create', draft)
    await wrapper.find('select[id$="-calendar"]').setValue('gregorian')
    expect(draft.laneId).toBe('l1')
  })

  it('draws the pickers on the event calendar even with no lane', async () => {
    const wrapper = mountForm('edit', emptyDraft(null, 'moon'))
    await openTab(wrapper, '時間')
    expect(wrapper.findComponent(VisualDateRange).props('ruleset').id).toBe('moon')
  })

  it('clips far enough out that the name field, set 7px out, keeps its border and 2px focus ring', () => {
    const reach = Number(formSource.match(/\.tef \{[^}]*margin-inline: -(\d+)px; padding-inline: \1px/)?.[1])
    const out = Number(formSource.match(/\.tef__name \{[^}]*margin-left: -(\d+)px/)?.[1])
    expect(reach).toBeGreaterThanOrEqual(out + 2)
  })

  it('keeps the form and every block inside the panel width', () => {
    expect(formSource).toMatch(/\.tef \{[^}]*overflow-x: hidden/)
    expect(formSource).toMatch(/\.tef \{[^}]*min-width: 0/)
    expect(formSource).toMatch(/\.tef > \* \{[^}]*max-width: 100%[^}]*min-width: 0[^}]*box-sizing: border-box/)
    expect(formSource).toMatch(/\.tef__dates \{[^}]*min-width: 0/)
    expect(formSource).toMatch(/\.tef \.nl-input \{[^}]*box-sizing: border-box/)
    expect(formSource).toMatch(/\.tef__lane \{[^}]*min-width: 0/)
  })

  it('keeps the heading and the action buttons on one row', () => {
    expect(formSource).not.toMatch(/\.tef__head \{[^}]*flex-wrap/)
    expect(formSource).toMatch(/\.tef__head \{[^}]*min-height: var\(--control-sm\)/)
    expect(formSource).toMatch(/\.tef__mode \{[^}]*flex: 1 0 auto/)
    expect(formSource).toMatch(/\.tef__mode \{[^}]*white-space: nowrap/)
  })
})

describe('TimelineEventForm panel layout', () => {
  const modes = ['create', 'edit', 'view'] as const
  const mounted: { wrapper: ReturnType<typeof mountForm>; host: HTMLElement }[] = []

  beforeEach(() => {
    setActivePinia(createPinia())
    useCalendarStore().rulesets = [gregorian, moon]
  })

  afterEach(() => {
    for (const { wrapper, host } of mounted.splice(0)) {
      wrapper.unmount()
      host.remove()
    }
  })

  /** Mounts the form docked to a panel, on its Time tab. */
  async function mountPanel(mode: (typeof modes)[number], draft = emptyDraft()) {
    const host = document.createElement('section')
    host.getBoundingClientRect = () => ({ left: 600, right: 800, top: 100, bottom: 500, width: 200, height: 400 }) as DOMRect
    document.body.append(host)
    const wrapper = mountForm(mode, draft, null, { dockTo: host })
    mounted.push({ wrapper, host })
    await openTab(wrapper, '時間')
    return wrapper
  }

  /** The half disc docked to the panel. Teleported, so it is looked up on the page root. */
  const docked = () => document.querySelector('svg.mw.is-docked[aria-label^="開始"]') as SVGSVGElement

  /** Clicks the disc's slice `offset` steps from the 9 o'clock position, as MonthWheel's own tests do. */
  function clickDial(svg: SVGSVGElement, offset: number, slices = 12) {
    Object.assign(svg, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 220, right: 220, bottom: 220 }) as DOMRect })
    const angle = Math.PI - offset * ((2 * Math.PI) / slices)
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 110 + 90 * Math.cos(angle), clientY: 110 + 90 * Math.sin(angle) }))
  }

  /** A draft whose start year is set, so the start month wheel is live in edit and create. */
  const scheduledDraft = () => {
    const draft = emptyDraft()
    draft.start = { year: 415, month: 1, day: null, hour: null }
    return draft
  }

  it.each(modes)('docks no disc while the Time tab is closed in %s mode', async (mode) => {
    const wrapper = await mountPanel(mode)
    await openTab(wrapper, '資料')
    expect(document.querySelectorAll('svg.mw.is-docked')).toHaveLength(0)
  })

  it.each(modes)('docks a half disc for each side to the panel and draws no inline wheel in %s mode', async (mode) => {
    const wrapper = await mountPanel(mode)
    expect(document.querySelectorAll('svg.mw.is-docked')).toHaveLength(2)
    expect(wrapper.find('svg.mw').exists()).toBe(false)
  })

  it.each(modes)('locks the docked disc only in %s mode', async (mode) => {
    await mountPanel(mode, scheduledDraft())
    expect(docked().classList.contains('is-off')).toBe(mode === 'view')
  })

  it.each(['create', 'edit'] as const)('picks a month on the docked disc in %s mode', async (mode) => {
    const draft = scheduledDraft()
    await mountPanel(mode, draft)
    clickDial(docked(), 2)
    expect(draft.start.month).toBe(3)
  })

  it('ignores clicks and the wheel on the docked disc in view mode, and still switches the tabs', async () => {
    const draft = scheduledDraft()
    const wrapper = await mountPanel('view', draft)
    clickDial(docked(), 2)
    docked().dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true, bubbles: true }))
    expect(draft.start.month).toBe(1)
    await openTab(wrapper, '資料')
    expect(wrapper.findAll('[role="tab"]')[0].attributes('aria-selected')).toBe('true')
  })
})

describe('TimelineEventForm summary design', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useCalendarStore().rulesets = [gregorian, moon]
    localStorage.setItem('timelinePanelDesignV1', 'summary')
  })

  afterEach(() => {
    localStorage.removeItem('timelinePanelDesignV1')
  })

  it('has a Summary and a Links tab, and edits the time on the summary', async () => {
    const wrapper = mountForm('edit', emptyDraft())
    await flushPromises()
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(['摘要 Summary', '連結 Links'])
    expect(wrapper.find('.tef__name').exists()).toBe(true)
    expect(wrapper.findAll('.vdr__side')).toHaveLength(2)
  })

  it('pins the time above the scroller: how long it lasts on the line, its dates under the ends', async () => {
    const draft = emptyDraft()
    draft.start = { year: 312, month: 3, day: 5, hour: null }
    draft.end = { year: 314, month: 5, day: 9, hour: null }
    const wrapper = mountForm('edit', draft)
    await flushPromises()
    const block = wrapper.get('.tef__span')
    expect(block.element.tagName).toBe('DIV')
    expect(block.element.closest('.tef__scroll')).toBeNull()
    expect(block.get('.tef__span-line').text()).toContain('經過 2 年 2 個月 5 日')
    expect(block.findAll('.tef__date')).toHaveLength(2)
    // The editor is always open under it; the line between the two ends is a plain rule.
    expect(wrapper.findAll('.vdr__side')).toHaveLength(2)
    expect(wrapper.find('.vdr .tef__elapsed').exists()).toBe(false)
    expect(wrapper.find('.tef__split').exists()).toBe(true)
    draft.end = { year: null, month: null, day: null, hour: null }
    await wrapper.setProps({ draft: { ...draft } })
    expect(wrapper.find('.tef__span-line').exists()).toBe(false)
    expect(wrapper.get('.tef__span-note').text()).toContain('時間點')
  })
})
