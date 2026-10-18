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
      lanes: [{ id: 'l1', name: '主線', sort: 0, origin: 'own' }],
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

describe('TimelineEventForm', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('lays out the start and end parts as two single rows of year, month, day and hour', () => {
    const wrapper = mountForm()
    const ranges = wrapper.findAll('.tef__range > .tef__row')
    expect(ranges).toHaveLength(2)
    for (const row of ranges) expect(row.findAll('input')).toHaveLength(4)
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
