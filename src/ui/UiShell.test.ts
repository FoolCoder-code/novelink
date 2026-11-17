import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import UiShell from './UiShell.vue'
import UiPageHeader from './UiPageHeader.vue'
import UiPanel from './UiPanel.vue'

let mounted: ReturnType<typeof mount> | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

const slots = {
  rail: '<span id="rail">rail</span>',
  sidebar: '<span id="side">side</span>',
  default: '<span id="main">main</span>',
  inspector: '<span id="insp">insp</span>',
  status: '<span id="status">status</span>',
}
const build = (width?: number) => {
  mounted = mount(UiShell, { props: { width, sidebarLabel: '索引', inspectorLabel: '檢視' }, slots, attachTo: document.body })
  return mounted
}

describe('UiShell', () => {
  it('shows every region when it is wide', () => {
    const shell = build(1400)
    expect(shell.attributes('data-fold')).toBe('none')
    for (const id of ['rail', 'side', 'main', 'insp', 'status']) expect(shell.find(`#${id}`).exists(), id).toBe(true)
    expect(shell.findAll('[data-ui="shell-toggle"]')).toHaveLength(0)
  })

  it('folds the inspector first and offers a button to open it', async () => {
    const shell = build(1000)
    expect(shell.attributes('data-fold')).toBe('inspector')
    expect(shell.find('[data-region="inspector"]').isVisible()).toBe(false)
    const toggles = shell.findAll('[data-ui="shell-toggle"]')
    expect(toggles).toHaveLength(1)
    await toggles[0].trigger('click')
    const inspector = shell.get('[data-region="inspector"]')
    expect(inspector.isVisible()).toBe(true)
    // Opened over the main area on purpose.
    expect(inspector.attributes('data-layered')).toBeDefined()
  })

  it('folds both sidebars on a narrow shell, each with its own button', () => {
    const shell = build(700)
    expect(shell.attributes('data-fold')).toBe('sidebars')
    expect(shell.findAll('[data-ui="shell-toggle"]')).toHaveLength(2)
    expect(shell.find('[data-region="sidebar"]').isVisible()).toBe(false)
  })

  it('closes an opened sidebar with the same button and with Escape', async () => {
    const shell = build(700)
    const [side] = shell.findAll('[data-ui="shell-toggle"]')
    await side.trigger('click')
    expect(shell.get('[data-region="sidebar"]').isVisible()).toBe(true)
    expect(side.attributes('aria-expanded')).toBe('true')
    await side.trigger('click')
    expect(shell.get('[data-region="sidebar"]').isVisible()).toBe(false)
    await side.trigger('click')
    await shell.trigger('keydown', { key: 'Escape' })
    expect(shell.get('[data-region="sidebar"]').isVisible()).toBe(false)
  })

  it('names each toggle so assistive tech can read it', () => {
    const shell = build(700)
    expect(shell.findAll('[data-ui="shell-toggle"]').map((b) => b.attributes('aria-label'))).toEqual(['索引', '檢視'])
  })

  it('closes an opened sidebar when the shell grows wide enough to show it', async () => {
    const shell = build(700)
    await shell.findAll('[data-ui="shell-toggle"]')[0].trigger('click')
    await shell.setProps({ width: 1400 })
    expect(shell.attributes('data-fold')).toBe('none')
    expect(shell.find('[data-layered]').exists()).toBe(false)
  })
})

describe('UiPageHeader and UiPanel', () => {
  it('puts the title and the actions in the header', () => {
    const header = mount(UiPageHeader, { props: { title: '時間軸' }, slots: { actions: '<button>新增</button>' } })
    expect(header.get('[data-ui="page-header"]').text()).toContain('時間軸')
    expect(header.get('button').text()).toBe('新增')
  })

  it('titles a panel and holds its content', () => {
    const panel = mount(UiPanel, { props: { title: '細節' }, slots: { default: '<p>內容</p>' } })
    expect(panel.get('[data-ui="panel"]').text()).toContain('細節')
    expect(panel.get('p').text()).toBe('內容')
  })

  it('draws a panel without a title when none is given', () => {
    const panel = mount(UiPanel, { slots: { default: '<p>內容</p>' } })
    expect(panel.find('[data-ui="panel-title"]').exists()).toBe(false)
  })
})
