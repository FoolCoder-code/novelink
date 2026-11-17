import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import UiPanel from './UiPanel.vue'
import UiSideLinks from './UiSideLinks.vue'
import UiTextarea from './UiTextarea.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import UiSideFrame from './UiSideFrame.vue'
import UiSwitchRow from './UiSwitchRow.vue'

beforeEach(() => setActivePinia(createPinia()))

describe('UiSideFrame', () => {
  it('puts a side list beside a titled main area, with room for actions and a foot', () => {
    const frame = mount(UiSideFrame, {
      props: { navTitle: '全域', title: '全域設定' },
      slots: { nav: '<nav id="n">nav</nav>', 'nav-foot': '<a id="f">foot</a>', actions: '<button id="a">x</button>', default: '<p id="m">main</p>' },
    })
    expect(frame.get('[data-ui="side-frame-nav"] h2').text()).toBe('全域')
    expect(frame.find('[data-ui="side-frame-nav"] #n').exists()).toBe(true)
    expect(frame.find('[data-ui="side-frame-nav"] #f').exists()).toBe(true)
    expect(frame.get('h1').text()).toBe('全域設定')
    expect(frame.find('[data-ui="side-frame-actions"] #a').exists()).toBe(true)
    expect(frame.find('[data-ui="side-frame-main"] #m').exists()).toBe(true)
  })

  it('omits the foot when none is given', () => {
    const frame = mount(UiSideFrame, { props: { navTitle: 'a', title: 'b' } })
    expect(frame.find('[data-ui="side-frame-foot"]').exists()).toBe(false)
  })
})

describe('UiSwitchRow', () => {
  it('shows an info tip, then the label, then the switch, tied together by id', () => {
    const row = mount(UiSwitchRow, { props: { id: 'x', label: '常駐', hint: '說明', modelValue: true } })
    const root = row.get('[data-ui="switch-row"]').element
    expect([...root.children].map((c) => c.getAttribute('data-ui') ?? c.tagName.toLowerCase())).toEqual(['info-tip', 'label', 'switch'])
    expect(row.get('label').attributes('for')).toBe('x')
    expect((row.get('#x').element as HTMLInputElement).checked).toBe(true)
  })

  it('has no info tip without a hint, and passes the change on', async () => {
    const row = mount(UiSwitchRow, { props: { id: 'y', label: '甲', modelValue: false } })
    expect(row.find('[data-ui="info-tip"]').exists()).toBe(false)
    await row.get('#y').setValue(true)
    expect(row.emitted('update:modelValue')).toEqual([[true]])
  })
})

describe('UiPanel subtitle and foot', () => {
  it('can show a subtitle under the title and a note in the foot', () => {
    const panel = mount(UiPanel, { props: { title: '版面', subtitle: '顯示方式' }, slots: { default: 'a', foot: '尚未啟用' } })
    expect(panel.get('[data-ui="panel-subtitle"]').text()).toBe('顯示方式')
    expect(panel.get('[data-ui="panel-foot"]').text()).toBe('尚未啟用')
  })

  it('draws neither without them', () => {
    const panel = mount(UiPanel, { props: { title: 't' }, slots: { default: 'a' } })
    expect(panel.find('[data-ui="panel-subtitle"]').exists()).toBe(false)
    expect(panel.find('[data-ui="panel-foot"]').exists()).toBe(false)
  })
})

describe('UiTextarea', () => {
  it('is a labelled-by-id text area that emits what is typed and can be marked invalid', async () => {
    const area = mount(UiTextarea, { props: { modelValue: '甲', invalid: true, rows: 4 }, attrs: { id: 'notes' } })
    const el = area.get('textarea')
    expect(el.attributes('id')).toBe('notes')
    expect(el.attributes('rows')).toBe('4')
    expect(el.attributes('aria-invalid')).toBe('true')
    expect(el.attributes('data-ui')).toBe('textarea')
    await el.setValue('乙')
    expect(area.emitted('update:modelValue')).toEqual([['乙']])
  })
})

describe('UiSideLinks', () => {
  it('lists links and marks the current page', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/a', component: { template: '<i />' } }, { path: '/b', component: { template: '<i />' } }] })
    await router.push('/b')
    const links = mount(UiSideLinks, { props: { items: [{ id: 'a', to: '/a', label: '甲' }, { id: 'b', to: '/b', label: '乙' }], label: '分區' }, global: { plugins: [router] } })
    expect(links.get('[data-ui="side-links"]').attributes('aria-label')).toBe('分區')
    expect(links.findAll('a').map((a) => a.text())).toEqual(['甲', '乙'])
    expect(links.findAll('a').map((a) => a.attributes('aria-current'))).toEqual([undefined, 'page'])
  })
})
