import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
    isMaximized: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
  }),
}))

import AppShell from './AppShell.vue'

const Icon = defineComponent({ render: () => h('svg') })

const navTop = [
  { id: 'overview', label: '概覽 Overview', icon: Icon },
  { id: 'write', label: '寫作 Writing', icon: Icon },
]
const navBottom = [{ id: 'settings', label: '專案設定 Project settings', icon: Icon }]

const slots = {
  sidebar: '<div>SIDEBAR_SLOT</div>',
  default: '<div>MAIN_SLOT</div>',
  inspector: '<div>INSPECTOR_SLOT</div>',
  'status-end': '<span>STATUS_END_SLOT</span>',
}

function mountShell(props: Record<string, unknown> = {}) {
  return mount(AppShell, {
    props: { navTop, navBottom, current: 'overview', saved: true, ...props },
    slots,
  })
}

describe('AppShell', () => {
  it('has the nl root class', () => {
    expect(mountShell().classes()).toContain('nl')
  })

  it('renders all four slots', () => {
    const text = mountShell().text()
    expect(text).toContain('SIDEBAR_SLOT')
    expect(text).toContain('MAIN_SLOT')
    expect(text).toContain('INSPECTOR_SLOT')
    expect(text).toContain('STATUS_END_SLOT')
  })

  it('hides the sidebar when showSidebar is false', () => {
    const wrapper = mountShell({ showSidebar: false })
    expect(wrapper.find('aside[aria-label^="側欄"]').exists()).toBe(false)
    expect(wrapper.find('[role="separator"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('SIDEBAR_SLOT')
  })

  it('hides the inspector when showInspector is false', () => {
    const wrapper = mountShell({ showInspector: false })
    expect(wrapper.find('aside[aria-label^="檢視面板"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('INSPECTOR_SLOT')
  })

  it('renders only the default slot in focus mode', () => {
    const wrapper = mountShell({ focus: true })
    expect(wrapper.text()).toContain('MAIN_SLOT')
    expect(wrapper.text()).not.toContain('SIDEBAR_SLOT')
    expect(wrapper.text()).not.toContain('INSPECTOR_SLOT')
    expect(wrapper.text()).not.toContain('STATUS_END_SLOT')
    expect(wrapper.find('header').exists()).toBe(false)
    expect(wrapper.find('footer').exists()).toBe(false)
    expect(wrapper.find('nav').exists()).toBe(false)
  })

  it('re-emits NavRail select as navigate', async () => {
    const wrapper = mountShell()
    await wrapper.find('button[aria-label="寫作 Writing"]').trigger('click')
    expect(wrapper.emitted('navigate')).toEqual([['write']])
  })
})

describe('AppShell search forwarding', () => {
  it('re-emits search from the title bar', async () => {
    const w = mount(AppShell, { props: { navTop: [], navBottom: [], current: '', saved: true } })
    await w.get('.nl-titlebar__search').trigger('click')
    expect(w.emitted('search')).toHaveLength(1)
  })
})

describe('AppShell sidebar target', () => {
  it('gives the sidebar aside the shell-sidebar id for teleports', () => {
    expect(mountShell().find('aside#shell-sidebar').exists()).toBe(true)
  })
})
