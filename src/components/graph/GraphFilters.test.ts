import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { GRAPH_SETTINGS_DEFAULTS, type GraphFilters as Filters } from '@/api/graph'
import GraphFilters from './GraphFilters.vue'
import { menuItems } from '@/bodyPopups'

const types = [
  { id: 'item', name: '物品', color: 'entity-item', shape: 'triangle', count: 3 },
  { id: 'char', name: '角色', color: 'entity-character', shape: 'circle', count: 9 },
]
const kinds = [{ kind: '仇敵', count: 1 }, { kind: '任職', count: 8 }, { kind: '父女', count: 2 }]

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
})

const mountPanel = (filters: Partial<Filters> = {}, rareBelow = 0) =>
  mount(GraphFilters, { props: { filters: { ...GRAPH_SETTINGS_DEFAULTS.filters, ...filters }, types, kinds, rareBelow } })
type Panel = ReturnType<typeof mountPanel>
const sections = (wrapper: Panel) => wrapper.findAll('.graph-filters__section')
const names = (wrapper: Panel) => sections(wrapper).map((s) => s.findAll('li .graph-filters__name').map((n) => n.text()))
const last = (wrapper: Panel) => wrapper.emitted('change')!.at(-1)![0]

describe('the lists', () => {
  it('sorts each list on its own, and remembers it', async () => {
    const wrapper = mountPanel()
    expect(names(wrapper)).toEqual([['角色', '物品'], ['任職', '父女', '仇敵']])
    await sections(wrapper)[1].find('.nl-vb__menu').trigger('click')
    await menuItems()[1].trigger('click')
    const sorted = [['角色', '物品'], ['仇敵', '任職', '父女'].sort((a, b) => a.localeCompare(b, 'zh-Hant'))]
    expect(names(wrapper)).toEqual(sorted)
    expect(names(mountPanel())).toEqual(sorted)
  })

  it('folds a section and remembers it, but shows matches inside of it', async () => {
    const wrapper = mountPanel()
    await sections(wrapper)[1].find('.graph-filters__toggle').trigger('click')
    expect(names(wrapper)).toEqual([['角色', '物品'], []])
    const again = mountPanel()
    expect(sections(again)[1].find('.graph-filters__toggle').attributes('aria-expanded')).toBe('false')
    await again.find('[data-testid="find"]').setValue('仇')
    expect(names(again)).toEqual([[], ['仇敵']])
  })

  it('hides and shows one item', async () => {
    const wrapper = mountPanel({ relationKinds: ['父女'] })
    await sections(wrapper)[0].findAll('li input')[1].setValue(false)
    expect(last(wrapper)).toEqual({ typeIds: ['item'] })
    await sections(wrapper)[1].findAll('li input')[1].setValue(true)
    expect(last(wrapper)).toEqual({ relationKinds: [] })
  })

  it('hides or shows a whole section, and only the matches while something is looked for', async () => {
    const wrapper = mountPanel({ relationKinds: ['父女'] })
    const all = () => sections(wrapper)[1].find<HTMLInputElement>('.graph-filters__head input')
    expect(all().element.indeterminate).toBe(true)
    await all().setValue(true)
    expect(last(wrapper)).toEqual({ relationKinds: [] })
    await wrapper.find('[data-testid="find"]').setValue('仇')
    await all().setValue(false)
    expect(last(wrapper)).toEqual({ relationKinds: ['父女', '仇敵'] })
  })
})

describe('the main type', () => {
  it('offers every type and none', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[role="combobox"]').trigger('click')
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual(['無', '物品', '角色'])
    await wrapper.findAll('[role="option"]')[2].trigger('click')
    expect(last(wrapper)).toEqual({ mainTypeId: 'char' })
  })

  const open = (wrapper: Panel) => sections(wrapper).map((section) => section.find('.graph-filters__toggle').attributes('aria-expanded'))
  const setMain = (wrapper: Panel, mainTypeId: string | null) => wrapper.setProps({ filters: { ...GRAPH_SETTINGS_DEFAULTS.filters, mainTypeId } })

  it('folds the types while it is set, and unfolds them after', async () => {
    const wrapper = mountPanel()
    await setMain(wrapper, 'char')
    expect(open(wrapper)).toEqual(['false', 'true'])
    await setMain(wrapper, null)
    expect(open(wrapper)).toEqual(['true', 'true'])
  })

  it('leaves the types folded after, when they were folded before, also when they were opened meanwhile', async () => {
    const wrapper = mountPanel()
    await sections(wrapper)[0].find('.graph-filters__toggle').trigger('click')
    await setMain(wrapper, 'char')
    await sections(wrapper)[0].find('.graph-filters__toggle').trigger('click')
    expect(open(wrapper)).toEqual(['true', 'true'])
    await setMain(wrapper, null)
    expect(open(wrapper)).toEqual(['false', 'true'])
  })

  it('makes the types below unavailable, and not the kinds', async () => {
    const wrapper = mountPanel({ mainTypeId: 'char' })
    await sections(wrapper)[0].find('.graph-filters__toggle').trigger('click')
    const locked = sections(wrapper).map((s) => s.findAll('li label').map((l) => l.attributes('aria-disabled')))
    expect(locked).toEqual([['true', 'true'], [undefined, undefined, undefined]])
    expect(sections(wrapper)[0].find('.graph-filters__head input').attributes('disabled')).toBeDefined()
  })
})

describe('rare kinds', () => {
  it('makes those kinds unavailable and leaves them out of the count', () => {
    const wrapper = mountPanel({ rareKinds: 'auto', relationKinds: ['父女'] }, 2)
    expect(sections(wrapper)[1].findAll('li label').map((l) => l.attributes('aria-disabled'))).toEqual([undefined, undefined, 'true'])
    expect(sections(wrapper)[1].find('.graph-filters__count').text()).toBe('1/3')
  })

  it('takes a share of 1 to 100 percent', async () => {
    const wrapper = mountPanel({ rareKinds: 'top', rareTop: 50 }, 2)
    expect(wrapper.find('[data-testid="rare-min"]').exists()).toBe(false)
    const input = wrapper.find<HTMLInputElement>('[data-testid="rare-top"]')
    await input.setValue('100')
    expect(last(wrapper)).toEqual({ rareTop: 100 })
    for (const wrong of ['101', '0', '']) {
      await input.setValue(wrong)
      expect(input.element.value).toBe('50')
    }
    expect(wrapper.emitted('change')).toHaveLength(1)
  })

  it('switches the mode, and asks for a number only when it is fixed', async () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-testid="rare-min"]').exists()).toBe(false)
    await wrapper.findAll('[role="radio"]')[2].trigger('click')
    expect(last(wrapper)).toEqual({ rareKinds: 'fixed' })
    const fixed = mountPanel({ rareKinds: 'fixed', rareMin: 3 }, 3)
    await fixed.find('[data-testid="rare-min"]').setValue('5')
    expect(last(fixed)).toEqual({ rareMin: 5 })
    await fixed.find('[data-testid="rare-min"]').setValue('0')
    expect(fixed.emitted('change')).toHaveLength(1)
    expect(fixed.find<HTMLInputElement>('[data-testid="rare-min"]').element.value).toBe('3')
  })
})

describe('the reset', () => {
  it('is always there, but can be used only when something is held back', () => {
    const disabled = (filters: Partial<Filters>) => mountPanel(filters).find('.graph-filters__reset').attributes('disabled') !== undefined
    expect(disabled({ showAliasOff: true })).toBe(true)
    expect(disabled({ search: '林' })).toBe(false)
  })

  it('shows everything again and leaves the rest of the settings', async () => {
    const wrapper = mountPanel({ showAliasOff: true, typeIds: ['item'], search: '林', rareKinds: 'top', rareMin: 7, rareTop: 30 })
    await wrapper.find('.graph-filters__reset').trigger('click')
    expect(last(wrapper)).toEqual({ ...GRAPH_SETTINGS_DEFAULTS.filters, showAliasOff: true, rareMin: 7, rareTop: 30 })
  })
})
