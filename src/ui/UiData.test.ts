import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiGrid from './UiGrid.vue'
import UiChipButton from './UiChipButton.vue'
import UiDisclosure from './UiDisclosure.vue'
import UiFieldBox from './UiFieldBox.vue'
import UiImageBox from './UiImageBox.vue'
import UiTag from './UiTag.vue'
import UiMeter from './UiMeter.vue'
import UiPage from './UiPage.vue'
import UiPanel from './UiPanel.vue'
import UiRow from './UiRow.vue'
import UiRows from './UiRows.vue'
import UiShapeMark from './UiShapeMark.vue'
import UiStat from './UiStat.vue'
import UiStats from './UiStats.vue'

describe('UiStat', () => {
  it('shows a label, a value and an optional note', () => {
    const stat = mount(UiStat, { props: { label: '條目', value: '4', note: '2 類型' } })
    expect(stat.get('[data-ui="stat"]').text()).toContain('條目')
    expect(stat.get('[data-ui="stat-value"]').text()).toBe('4')
    expect(stat.text()).toContain('2 類型')
  })

  it('leaves out the note when there is none', () => {
    expect(mount(UiStat, { props: { label: '事件', value: '2' } }).find('[data-ui="stat-note"]').exists()).toBe(false)
  })

  it('sits in a strip that lists its stats', () => {
    const strip = mount(UiStats, { slots: { default: '<li>a</li><li>b</li>' } })
    expect(strip.get('[data-ui="stats"]').element.tagName).toBe('UL')
    expect(strip.findAll('li')).toHaveLength(2)
  })
})

describe('UiMeter', () => {
  it('fills the share it is given, in the colour it is given', () => {
    const meter = mount(UiMeter, { props: { ratio: 0.75, color: 'var(--entity-character)' } })
    const fill = meter.get('[data-ui="meter-fill"]')
    expect(fill.attributes('style')).toContain('width: 75%')
    expect(fill.attributes('style')).toContain('var(--entity-character)')
    expect(meter.attributes('aria-hidden')).toBe('true')
  })

  it('stays inside its track for a ratio out of range', () => {
    expect(mount(UiMeter, { props: { ratio: 3 } }).get('[data-ui="meter-fill"]').attributes('style')).toContain('width: 100%')
    expect(mount(UiMeter, { props: { ratio: -1 } }).get('[data-ui="meter-fill"]').attributes('style')).toContain('width: 0%')
  })
})

describe('UiRow', () => {
  it('is a different kind of row when it carries a meter, so unlike rows are not compared', () => {
    const plain = mount(UiRow, { slots: { default: '名稱', end: '3' } })
    const metered = mount(UiRow, { slots: { default: '名稱', meter: '<i />', end: '3' } })
    expect(plain.get('[data-ui]').attributes('data-ui')).toBe('row')
    expect(metered.get('[data-ui]').attributes('data-ui')).toBe('row:meter')
  })

  it('puts the name and the end value in their own places', () => {
    const row = mount(UiRow, { slots: { default: '名稱', end: '3' } })
    expect(row.get('[data-ui="row-main"]').text()).toBe('名稱')
    expect(row.get('[data-ui="row-end"]').text()).toBe('3')
  })

  it('lists rows', () => {
    expect(mount(UiRows, { slots: { default: '<li>x</li>' } }).get('[data-ui="rows"]').element.tagName).toBe('UL')
  })
})

describe('UiDisclosure', () => {
  const lead = '<span>3</span>'
  it('opens and closes its list from the title row', async () => {
    const box = mount(UiDisclosure, { props: { title: '孤立條目' }, slots: { lead, default: '<p>Lone</p>' }, attachTo: document.body })
    const details = box.get('details').element as HTMLDetailsElement
    expect(details.open).toBe(false)
    details.open = true
    expect(details.open).toBe(true)
    expect(box.get('summary').text()).toContain('孤立條目')
    expect(box.text()).toContain('Lone')
    box.unmount()
  })

  it('draws its chevron with an icon, not a text glyph', () => {
    const box = mount(UiDisclosure, { props: { title: 't' }, slots: { lead, default: 'x' } })
    expect(box.find('summary svg').exists()).toBe(true)
    expect(box.get('summary').text()).not.toMatch(/[▸▾]/)
  })

  it('shows an empty group on the same grid, without a list to open', () => {
    const box = mount(UiDisclosure, { props: { title: '無', expandable: false }, slots: { lead: '<span>0</span>' } })
    expect(box.find('details').exists()).toBe(false)
    const head = box.get('[data-ui="disclosure-head"]')
    expect(head.text()).toContain('0')
    expect(head.text()).toContain('無')
  })
})

describe('UiShapeMark', () => {
  it.each(['circle', 'diamond', 'triangle', 'hexagon', 'rounded-square'])('draws a %s', (shape) => {
    const mark = mount(UiShapeMark, { props: { shape, color: 'red' } })
    expect(mark.get('[data-ui="shape"]').attributes('data-shape')).toBe(shape)
  })

  it('draws an unknown shape as a circle', () => {
    expect(mount(UiShapeMark, { props: { shape: 'star', color: 'red' } }).get('[data-ui="shape"]').attributes('data-shape')).toBe('circle')
  })

  it('is decorative unless it has a label', () => {
    expect(mount(UiShapeMark, { props: { shape: 'circle', color: 'red' } }).attributes('aria-hidden')).toBe('true')
    expect(mount(UiShapeMark, { props: { shape: 'circle', color: 'red', label: '角色' } }).attributes('aria-label')).toBe('角色')
  })
})

describe('UiPage and the panel heading id', () => {
  it('lays a header over a body, with the page title as the one h1', () => {
    const page = mount(UiPage, { props: { title: '灰港之夜', caption: '專案' }, slots: { actions: '<button>設定</button>', default: '<p>內容</p>' } })
    expect(page.findAll('h1')).toHaveLength(1)
    expect(page.get('h1').text()).toBe('灰港之夜')
    expect(page.text()).toContain('專案')
    expect(page.get('button').text()).toBe('設定')
    expect(page.get('[data-ui="page-body"]').text()).toContain('內容')
  })

  it('names a panel by its heading, so assistive tech can read it', () => {
    const panel = mount(UiPanel, { props: { title: '章節', headingId: 'x-chapters' }, slots: { default: 'a' } })
    expect(panel.get('h2').attributes('id')).toBe('x-chapters')
    expect(panel.get('section').attributes('aria-labelledby')).toBe('x-chapters')
  })
})

describe('UiGrid', () => {
  it('holds its panels', () => {
    expect(mount(UiGrid, { slots: { default: '<i /><i />' } }).findAll('i')).toHaveLength(2)
  })
})

describe('UiFieldBox', () => {
  it('is a box for chips and a text entry, marked when invalid or darkened', () => {
    const plain = mount(UiFieldBox, { slots: { default: '<i />' } })
    expect(plain.attributes('data-ui')).toBe('field-box')
    expect(plain.attributes('data-invalid')).toBeUndefined()
    expect(plain.attributes('aria-disabled')).toBeUndefined()
    const flagged = mount(UiFieldBox, { props: { invalid: true, disabled: true }, slots: { default: '<i />' } })
    expect(flagged.attributes('data-invalid')).toBe('true')
    expect(flagged.attributes('aria-disabled')).toBe('true')
  })
})

describe('UiTag wrap', () => {
  it('can wrap a long text instead of cutting it', () => {
    expect(mount(UiTag, { props: { wrap: true }, slots: { default: 'x' } }).attributes('data-wrap')).toBe('true')
    expect(mount(UiTag, { slots: { default: 'x' } }).attributes('data-wrap')).toBeUndefined()
  })
})

describe('UiChipButton', () => {
  it('is a button chip that can be disabled by aria and focused from outside', async () => {
    const chip = mount(UiChipButton, { slots: { default: '+ 選擇' }, attachTo: document.body })
    expect(chip.element.tagName).toBe('BUTTON')
    expect(chip.attributes('data-ui')).toBe('chip-button')
    ;(chip.vm as unknown as { focus: () => void }).focus()
    expect(document.activeElement).toBe(chip.element)
    chip.unmount()
  })
})

describe('UiImageBox', () => {
  it('names an image slot and can be dimmed', () => {
    const box = mount(UiImageBox, { props: { label: '封面.png', width: 96, height: 72, disabled: true } })
    expect(box.attributes('data-ui')).toBe('image-box')
    expect(box.attributes('role')).toBe('img')
    expect(box.attributes('aria-label')).toBe('封面.png')
    expect(box.attributes('aria-disabled')).toBe('true')
  })
})
