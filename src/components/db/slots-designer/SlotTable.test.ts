import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { defaultOptions, SLOT_KIND_LABELS, USER_SLOT_KINDS } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import SlotTable from './SlotTable.vue'
import type { DraftRow } from './useSlotsDraft'

beforeEach(() => {
  setActivePinia(createPinia())
})

function row(key: string, overrides: Partial<DraftRow> = {}): DraftRow {
  return {
    key,
    id: key,
    name: `欄位 ${key}`,
    kind: 'TEXT',
    required: false,
    showInList: false,
    options: {},
    width: null,
    origin: 'own',
    system: false,
    systemKey: null,
    ...overrides,
  }
}

const rows: DraftRow[] = [
  row('a', { name: '全名', required: true, showInList: true }),
  row('b', { name: '所屬勢力', kind: 'RELATION', options: { targetTypeId: 't2', multiple: false } }),
  row('c', { name: '經歷', kind: 'LIST', options: defaultOptions('LIST') }),
]

const typeNames = { t2: '勢力' }

function mountTable(props: Partial<{ rows: DraftRow[]; selectedKey: string | null; errors: Record<string, string>; disabled: boolean; canOverride: boolean }> = {}) {
  return mount(SlotTable, {
    props: { rows, selectedKey: null, errors: {}, typeNames, ...props },
  })
}

describe('SlotTable', () => {
  it('renders a real table with scoped column headers', () => {
    const wrapper = mountTable()
    expect(wrapper.find('table').exists()).toBe(true)
    const headers = wrapper.findAll('th')
    expect(headers.map((th) => th.text())).toEqual(['名稱 NAME', '類型 TYPE', '設定 OPTIONS', '必填 Required', '列表顯示 Show in list', '排序 Order'])
    for (const th of headers) expect(th.attributes('scope')).toBe('col')
  })

  it('renders one body row per slot with name, kind badge and options description', () => {
    const wrapper = mountTable()
    const trs = wrapper.findAll('tbody tr')
    expect(trs).toHaveLength(3)
    expect(trs[0].find('.st__name').text()).toBe('全名')
    expect(trs[0].find('.st__kind').text()).toBe('TEXT')
    expect(trs[0].find('.st__options').text()).toBe('單行 Single line')
    expect(trs[1].find('.st__options').text()).toBe('→ 勢力（單選） (single)')
    expect(trs[2].find('.st__options').text()).toBe('日期 + 文字')
  })

  it('shows required and show-in-list as a check or dash with hidden yes and no text', () => {
    const wrapper = mountTable()
    const cells = wrapper.findAll('tbody tr')[0].findAll('td')
    expect(cells[3].find('.st__check svg').exists()).toBe(true)
    expect(cells[3].find('.st__sr').text()).toBe('是 Yes')
    expect(cells[4].find('.st__check').exists()).toBe(true)
    const other = wrapper.findAll('tbody tr')[1].findAll('td')
    expect(other[3].find('.st__dash').text()).toBe('—')
    expect(other[3].find('.st__sr').text()).toBe('否 No')
  })

  it('marks only the selected row with aria-current and the tint class', () => {
    const wrapper = mountTable({ selectedKey: 'b' })
    const trs = wrapper.findAll('tbody tr')
    expect(trs[1].attributes('aria-current')).toBe('true')
    expect(trs[1].classes()).toContain('st__row--selected')
    expect(trs[0].attributes('aria-current')).toBeUndefined()
    expect(trs[0].classes()).not.toContain('st__row--selected')
  })

  it('emits select with the key when a name button is clicked', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('.st__name')[2].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['c']])
  })

  it('selects the row when a non-control cell is clicked', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('tbody tr')[1].findAll('td')[2].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['b']])
  })

  it('does not change selection when move up or move down is clicked', async () => {
    const wrapper = mountTable()
    const tr = wrapper.findAll('tbody tr')[1]
    await tr.find('[aria-label="上移 Move up"]').trigger('click')
    await tr.find('[aria-label="下移 Move down"]').trigger('click')
    expect(wrapper.emitted('move')).toHaveLength(2)
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('selects the row once when the name button is clicked', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('.st__name')[0].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['a']])
  })

  it('emits move with the delta from the move buttons', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('tbody tr')[1].find('[aria-label="上移 Move up"]').trigger('click')
    await wrapper.findAll('tbody tr')[1].find('[aria-label="下移 Move down"]').trigger('click')
    expect(wrapper.emitted('move')).toEqual([
      ['b', -1],
      ['b', 1],
    ])
  })

  it('disables move up on the first row and move down on the last row', () => {
    const wrapper = mountTable()
    const trs = wrapper.findAll('tbody tr')
    expect(trs[0].find('[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    expect(trs[0].find('[aria-label="下移 Move down"]').attributes('disabled')).toBeUndefined()
    expect(trs[2].find('[aria-label="下移 Move down"]').attributes('disabled')).toBeDefined()
  })

  it('disables every move button when disabled', () => {
    const wrapper = mountTable({ disabled: true })
    for (const button of wrapper.findAll('button[aria-label^="上移"], button[aria-label^="下移"]')) {
      expect(button.attributes('disabled')).toBeDefined()
    }
  })

  it('marks only the failing row, with no inline message', () => {
    const wrapper = mountTable({ errors: { b: '欄位名稱重複' } })
    const trs = wrapper.findAll('tbody tr')
    expect(trs[1].find('.st__name').attributes('aria-invalid')).toBe('true')
    expect(trs[0].find('.st__name').attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.text()).not.toContain('欄位名稱重複')
  })

  it('lists every slot kind as an informational pill', () => {
    const wrapper = mountTable()
    const pills = wrapper.findAll('.st__pill').map((pill) => pill.text())
    expect(pills).toEqual(USER_SLOT_KINDS.map((kind) => SLOT_KIND_LABELS[kind]))
    expect(wrapper.text()).toContain('可用的欄位類型 Slot types')
  })

  it('focuses the name button of a row by key', () => {
    const wrapper = mount(SlotTable, {
      props: { rows, selectedKey: null, errors: {}, typeNames },
      attachTo: document.body,
    })
    wrapper.vm.focusRow('b')
    expect(document.activeElement).toBe(wrapper.findAll('.st__name')[1].element)
    wrapper.unmount()
  })
})

describe('SlotTable language', () => {
  it('shows English only when primary is English and secondary is off', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = mount(SlotTable, {
      props: { rows, selectedKey: null, errors: {}, typeNames },
      global: { plugins: [pinia] },
    })
    expect(wrapper.find('thead').text()).toContain('NAME')
    expect(wrapper.find('[aria-label="Move up"]').exists()).toBe(true)
    expect(wrapper.find('h2').text()).toBe('Slot types')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })
})

describe('SlotTable origin rows', () => {
  const mixed: DraftRow[] = [
    row('g1', { name: '身分', origin: 'group' }),
    row('p1', { name: '外號', origin: 'project' }),
    row('p2', { name: '座右銘', origin: 'project' }),
  ]

  it('tags group rows 群組 and project rows 專案 and leaves own rows untagged', () => {
    const wrapper = mountTable({ rows: [...mixed, row('o1', { name: '自有', origin: 'own' })] })
    expect(wrapper.findAll('.st__origin').map((tag) => tag.text())).toEqual(['群組 Group', '專案 Project', '專案 Project'])
  })

  it('renders no move controls for group rows', () => {
    const wrapper = mountTable({ rows: mixed })
    const groupRow = wrapper.findAll('tbody tr')[0]
    expect(groupRow.findAll('button').filter((b) => b.attributes('aria-label')?.includes('移'))).toHaveLength(0)
  })

  it('moves only project rows and disables the first and last of them', () => {
    const wrapper = mountTable({ rows: mixed })
    const trs = wrapper.findAll('tbody tr')
    expect(trs[1].find('[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    expect(trs[1].find('[aria-label="下移 Move down"]').attributes('disabled')).toBeUndefined()
    expect(trs[2].find('[aria-label="上移 Move up"]').attributes('disabled')).toBeUndefined()
    expect(trs[2].find('[aria-label="下移 Move down"]').attributes('disabled')).toBeDefined()
  })

  it('emits move for a project row', async () => {
    const wrapper = mountTable({ rows: mixed })
    await wrapper.findAll('tbody tr')[2].find('[aria-label="上移 Move up"]').trigger('click')
    expect(wrapper.emitted('move')).toEqual([['p2', -1]])
  })
})

describe('SlotTable overrides', () => {
  const overrideRows: DraftRow[] = [
    row('g1', { name: '身分', origin: 'group' }),
    row('g2', { name: '出生地', origin: 'overridden' }),
    row('p1', { name: '外號', origin: 'project' }),
  ]

  it('tags an overridden row 欄位已覆寫 Slot overridden in a dashed style, not only by color', () => {
    const wrapper = mountTable({ rows: overrideRows, canOverride: true })
    const tags = wrapper.findAll('.st__origin')
    expect(tags.map((tag) => tag.text())).toEqual(['群組 Group', '欄位已覆寫 Slot overridden', '專案 Project'])
    expect(tags[1].classes()).toContain('st__origin--overridden')
    expect(tags[0].classes()).not.toContain('st__origin--overridden')
  })

  it('offers Override on group rows and Revert to group on overridden rows in a project window', () => {
    const wrapper = mountTable({ rows: overrideRows, canOverride: true })
    const [groupRow, overriddenRow, projectRow] = wrapper.findAll('tbody tr')
    expect(groupRow.findAll('.nl-btn').map((b) => b.text())).toEqual(['覆寫 Override'])
    expect(overriddenRow.findAll('.nl-btn').map((b) => b.text())).toEqual(['還原為群組 Revert to group'])
    expect(projectRow.findAll('.nl-btn').some((b) => b.text().includes('覆寫') || b.text().includes('還原'))).toBe(false)
  })

  it('shows no override actions when the table is not in a project window', () => {
    const wrapper = mountTable({ rows: overrideRows })
    expect(wrapper.findAll('tbody button').filter((b) => /覆寫|還原/.test(b.text()))).toHaveLength(0)
  })

  it('renders no move controls for overridden rows', () => {
    const wrapper = mountTable({ rows: overrideRows, canOverride: true })
    const overriddenRow = wrapper.findAll('tbody tr')[1]
    expect(overriddenRow.findAll('[aria-label^="上移"], [aria-label^="下移"]')).toHaveLength(0)
  })

  it('emits override for a group row and revert for an overridden row, by key', async () => {
    const wrapper = mountTable({ rows: overrideRows, canOverride: true })
    await wrapper.findAll('tbody tr')[0].find('.nl-btn').trigger('click')
    await wrapper.findAll('tbody tr')[1].find('.nl-btn').trigger('click')
    expect(wrapper.emitted('override')).toEqual([['g1']])
    expect(wrapper.emitted('revert')).toEqual([['g2']])
  })
})

describe('SlotTable time slot', () => {
  const time = row('w', { name: '時間', kind: 'DATE_RANGE', system: true, systemKey: 'when' })

  it('shows the timeline origin instead of the group or project origin', () => {
    const wrapper = mountTable({ rows: [time, rows[0]], canOverride: true })
    const timeRow = wrapper.findAll('tbody tr')[0]
    expect(timeRow.find('.ob--timeline').text()).toBe('時間軸 Timeline')
    expect(timeRow.find('.ob--group').exists()).toBe(false)
    expect(timeRow.find('.ob--project').exists()).toBe(false)
  })

  it('shows the timeline origin on a group-owned time slot with no override or move controls', () => {
    const wrapper = mountTable({ rows: [{ ...time, origin: 'group' }], canOverride: true })
    const timeRow = wrapper.find('tbody tr')
    expect(timeRow.find('.ob--timeline').text()).toBe('時間軸 Timeline')
    expect(timeRow.findAll('button').map((b) => b.text())).toEqual(['時間'])
  })

  it('has no move controls on the time slot but keeps them on other rows', () => {
    const wrapper = mountTable({ rows: [time, rows[0]] })
    const [timeRow, other] = wrapper.findAll('tbody tr')
    expect(timeRow.findAll('button').map((b) => b.attributes('aria-label'))).toEqual([undefined])
    expect(other.find('[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    expect(other.find('[aria-label="下移 Move down"]').attributes('disabled')).toBeDefined()
  })
})

describe('SlotTable narrow layout', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/slots-designer/SlotTable.vue'), 'utf8')

  it('stacks each slot in a narrow designer instead of scrolling the order buttons away', () => {
    expect(sfc).toMatch(/\n\.st \{[^}]*container-type:\s*inline-size/)
    const narrow = sfc.slice(sfc.indexOf('@container (max-width: 423px)'))
    expect(narrow).toMatch(/\.st__table tr \{[^}]*display:\s*grid/)
  })

  it('keeps table semantics and labels the two flags once the headers are hidden', () => {
    for (const tag of sfc.match(/<(table|td|th|tr|tbody|thead)\b[^>]*>/g) ?? []) expect(tag).toMatch(/role="/)
    expect(sfc).toMatch(/<span class="st__cell-label" aria-hidden="true">\{\{ label\('必填', 'Required'\) \}\}<\/span>/)
    expect(sfc).toMatch(/<span class="st__cell-label" aria-hidden="true">\{\{ label\('列表顯示', 'Show in list'\) \}\}<\/span>/)
  })
})
