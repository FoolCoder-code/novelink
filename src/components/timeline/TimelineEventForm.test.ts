import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import TimelineEventForm from './TimelineEventForm.vue'
import { emptyDraft } from '@/timeline/draft'
import { contrastRatio } from '@/db/entityVisual'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import formSource from './TimelineEventForm.vue?raw'

const tokensSource = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

function mountForm(
  mode: 'create' | 'edit' | 'view' = 'create',
  draft = emptyDraft(),
  entries = [{ id: 'e1', name: '林默' }],
) {
  return mount(TimelineEventForm, {
    props: {
      draft,
      mode,
      lanes: [{ id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }],
      entries,
      scenes: [],
      showScene: false,
      inherited: false,
      overridden: [],
      invalidField: null,
      deletable: false,
    },
  })
}

type Side = '開始' | '結束'

/** Finds a stepper by direction, side and part name (zh), since the label pairs zh with en. */
function stepper(wrapper: ReturnType<typeof mountForm>, dir: '增加' | '減少', side: Side, part: string) {
  return wrapper.findAll('button.tef__step').find((b) => {
    const text = b.attributes('aria-label') ?? ''
    return text.includes(dir) && text.includes(side) && text.includes(part)
  })!
}

function dateInput(wrapper: ReturnType<typeof mountForm>, side: Side, part: string) {
  return wrapper.findAll('input.tef__num').find((i) => {
    const text = i.attributes('aria-label') ?? ''
    return text.includes(side) && text.includes(part)
  })!
}

describe('TimelineEventForm', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows the marker of the chosen lane beside the lane select', async () => {
    expect(mountForm('edit').find('.tef__lane svg').exists()).toBe(false)
    const wrapper = mountForm('edit', { ...emptyDraft(), laneId: 'l1' })
    expect(wrapper.find('.tef__lane circle').exists()).toBe(true)
    await wrapper.setProps({ lanes: [{ id: 'l1', name: '主線', sort: 0, shape: 'hexagon', color: '#a1b2c3', origin: 'own' }] })
    expect(wrapper.find('.tef__lane polygon').exists()).toBe(true)
  })

  it('stacks the start and end parts as one column each, every part on its own row', () => {
    const wrapper = mountForm()
    const sides = wrapper.findAll('.tef__range > .tef__side')
    expect(sides).toHaveLength(2)
    for (const side of sides) {
      expect(side.findAll('.tef__part')).toHaveLength(4)
      expect(side.findAll('input')).toHaveLength(4)
      expect(side.findAll('.tef__step')).toHaveLength(8)
    }
  })

  it('gives every part a stepper pair, a visible name and an aria-label', () => {
    const wrapper = mountForm()
    expect(stepper(wrapper, '減少', '開始', '時').exists()).toBe(true)
    expect(stepper(wrapper, '增加', '結束', '年').exists()).toBe(true)
    expect(dateInput(wrapper, '開始', '月').exists()).toBe(true)
    expect(wrapper.find('.tef__part-name').text()).toContain('年')
  })

  it('takes the steppers out of the tab order, so tab runs input to input across both columns', () => {
    const wrapper = mountForm()
    const steps = wrapper.findAll('.tef__range button.tef__step')
    expect(steps).toHaveLength(16)
    for (const step of steps) expect(step.attributes('tabindex')).toBe('-1')
    const tabbable = wrapper.findAll('.tef__range button, .tef__range input').filter((el) => el.attributes('tabindex') !== '-1')
    expect(tabbable.map((el) => el.element.tagName)).toEqual(Array(8).fill('INPUT'))
    expect(tabbable.map((el) => el.attributes('aria-label'))).toEqual([
      '開始 Start 年 Year',
      '開始 Start 月 Month',
      '開始 Start 日 Day',
      '開始 Start 時 Hour',
      '結束 End 年 Year',
      '結束 End 月 Month',
      '結束 End 日 Day',
      '結束 End 時 Hour',
    ])
  })

  it('steps a part with the stepper buttons and keeps it inside its bounds', async () => {
    const draft = emptyDraft()
    const wrapper = mountForm('create', draft)
    await stepper(wrapper, '增加', '開始', '月').trigger('click')
    expect(draft.start.month).toBe(1)
    await stepper(wrapper, '減少', '開始', '月').trigger('click')
    expect(draft.start.month).toBe(1)
    draft.start.month = 12
    await stepper(wrapper, '增加', '開始', '月').trigger('click')
    expect(draft.start.month).toBe(12)
    draft.start.hour = 23
    await stepper(wrapper, '增加', '開始', '時').trigger('click')
    expect(draft.start.hour).toBe(23)
    draft.end.day = 31
    await stepper(wrapper, '增加', '結束', '日').trigger('click')
    expect(draft.end.day).toBe(31)
  })

  it('lets the year go negative and up to five digits', async () => {
    const draft = emptyDraft()
    draft.start.year = 0
    const wrapper = mountForm('create', draft)
    await stepper(wrapper, '減少', '開始', '年').trigger('click')
    expect(draft.start.year).toBe(-1)
    draft.start.year = 99999
    await stepper(wrapper, '增加', '開始', '年').trigger('click')
    expect(draft.start.year).toBe(99999)
    const year = dateInput(wrapper, '開始', '年')
    expect(year.attributes('min')).toBe('-99999')
    expect(year.attributes('max')).toBe('99999')
  })

  it('steps with ArrowUp and ArrowDown and stops at the bounds', async () => {
    const draft = emptyDraft()
    draft.start.hour = 5
    const wrapper = mountForm('create', draft)
    const hour = dateInput(wrapper, '開始', '時')
    await hour.trigger('keydown', { key: 'ArrowUp' })
    expect(draft.start.hour).toBe(6)
    await hour.trigger('keydown', { key: 'ArrowDown' })
    await hour.trigger('keydown', { key: 'ArrowDown' })
    expect(draft.start.hour).toBe(4)
    draft.start.hour = 0
    await hour.trigger('keydown', { key: 'ArrowDown' })
    expect(draft.start.hour).toBe(0)
  })

  it('offers the no-lane choice first, beside the project lanes', () => {
    const lane = mountForm().findAll('select').find((s) => s.find('option').text().includes('No lane'))!
    expect(lane.findAll('option').map((o) => (o.element as HTMLOptionElement).value)).toEqual(['', 'l1'])
    expect(lane.find('option').text()).toBe('未分軌 No lane')
  })

  it('locks the steppers and inputs of a view-only event', () => {
    const wrapper = mountForm('view')
    expect(stepper(wrapper, '增加', '開始', '年').attributes('disabled')).toBeDefined()
    expect(dateInput(wrapper, '結束', '日').attributes('disabled')).toBeDefined()
  })

  it('hides the browser spinner arrows in the date inputs', () => {
    expect(formSource).toMatch(/appearance:\s*textfield/)
    expect(formSource).toMatch(/::-webkit-inner-spin-button/)
    expect(formSource).toMatch(/::-webkit-outer-spin-button/)
    expect(formSource).not.toContain('.tef__row')
  })

  it('marks a new event as a draft and shows the keyboard hint', () => {
    const wrapper = mountForm('create')
    expect(wrapper.find('.tef__head .nl-tag').text()).toContain('DRAFT')
    expect(wrapper.find('.tef__hint').text()).toContain('Enter 建立 · Esc 取消')
  })

  it('shows neither the draft tag nor the hint when editing', () => {
    const wrapper = mountForm('edit')
    expect(wrapper.find('.tef__head .nl-tag').exists()).toBe(false)
    expect(wrapper.find('.tef__hint').exists()).toBe(false)
  })

  it('puts the participant picker inline with the chips as a dashed add pill', () => {
    const wrapper = mountForm('create')
    const picker = wrapper.find('.tef__chips .tef__add')
    expect(picker.exists()).toBe(true)
    expect(picker.attributes('aria-label')).toContain('加入參與者')
  })

  it('lists only entries that are not selected yet, and never the add trigger', async () => {
    const draft = emptyDraft()
    draft.participants = ['e1']
    const wrapper = mountForm('create', draft, [
      { id: 'e1', name: '林默' },
      { id: 'e2', name: '沈岳' },
    ])
    await wrapper.find('.tef__add').trigger('click')
    const options = wrapper.findAll('.tef__options button').map((b) => b.text())
    expect(options).toEqual(['沈岳'])
    expect(options.some((text) => text.includes('加入'))).toBe(false)
  })

  it('adds the chosen entry to the draft and closes the list', async () => {
    const draft = emptyDraft()
    const wrapper = mountForm('create', draft, [
      { id: 'e1', name: '林默' },
      { id: 'e2', name: '沈岳' },
    ])
    await wrapper.find('.tef__add').trigger('click')
    await wrapper.findAll('.tef__options button')[0].trigger('click')
    expect(draft.participants).toEqual(['e1'])
    expect(wrapper.find('.tef__options').exists()).toBe(false)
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

  it('disables the add trigger when every entry is already selected', () => {
    const draft = emptyDraft()
    draft.participants = ['e1']
    const wrapper = mountForm('create', draft, [{ id: 'e1', name: '林默' }])
    expect(wrapper.find('.tef__add').attributes('disabled')).toBeDefined()
  })
})
