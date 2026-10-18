import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Comment, defineComponent, h } from 'vue'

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

beforeEach(() => {
  setActivePinia(createPinia())
})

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

  it('hides the chrome in focus mode and keeps the page mounted', async () => {
    const wrapper = mountShell({ showSidebar: true, inspectorPersistent: true })
    const main = wrapper.find('main').element
    expect(wrapper.find('header').element.style.display).toBe('')

    await wrapper.setProps({ focus: true })
    expect(wrapper.find('header').element.style.display).toBe('none')
    expect(wrapper.find('footer').element.style.display).toBe('none')
    expect(wrapper.find('nav').element.style.display).toBe('none')
    expect(wrapper.find<HTMLElement>('.nl-pane').element.style.display).toBe('none')
    expect(wrapper.find<HTMLElement>('aside[aria-label^="檢視面板"]').element.style.display).toBe('none')
    expect(wrapper.find('main').element).toBe(main)
    expect(wrapper.text()).toContain('MAIN_SLOT')

    await wrapper.setProps({ focus: false })
    expect(wrapper.find('header').element.style.display).toBe('')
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

describe('AppShell inspector', () => {
  const base = { sidebar: '<div>SIDEBAR_SLOT</div>', default: '<div>MAIN_SLOT</div>' }

  it('hides the inspector when its slot is missing', () => {
    const w = mount(AppShell, { props: { navTop, navBottom, current: 'overview', saved: true }, slots: base })
    expect(w.find('#shell-inspector').exists()).toBe(false)
  })

  it('hides the inspector when its slot only renders comments or whitespace', () => {
    const emptySlots = [
      { inspector: () => h(Comment, 'v-if') },
      { inspector: () => [h(Comment, 'a'), ' '] },
      { inspector: () => [] },
    ]
    for (const extra of emptySlots) {
      const w = mount(AppShell, {
        props: { navTop, navBottom, current: 'overview', saved: true },
        slots: { ...base, ...extra },
      })
      expect(w.find('#shell-inspector').exists()).toBe(false)
    }
  })

  it('shows the inspector when its slot has content', () => {
    const w = mountShell()
    expect(w.find('aside#shell-inspector').exists()).toBe(true)
    expect(w.text()).toContain('INSPECTOR_SLOT')
  })

  it('shows the inspector when persistent even with an empty slot', () => {
    const w = mount(AppShell, {
      props: { navTop, navBottom, current: 'overview', saved: true, inspectorPersistent: true },
      slots: base,
    })
    expect(w.find('aside#shell-inspector').exists()).toBe(true)
  })

  it('keeps the inspector hidden when showInspector is false, even if persistent', () => {
    const w = mountShell({ showInspector: false, inspectorPersistent: true })
    expect(w.find('#shell-inspector').exists()).toBe(false)
  })
})

describe('AppShell sidebar target', () => {
  it('gives the sidebar aside the shell-sidebar id for teleports', () => {
    expect(mountShell().find('aside#shell-sidebar').exists()).toBe(true)
  })
})

describe('AppShell window kind', () => {
  const base = { sidebar: '<div>SIDEBAR_SLOT</div>', default: '<div>MAIN_SLOT</div>' }
  const shellFor = (windowKind?: 'project' | 'group') =>
    mount(AppShell, { props: { navTop, navBottom, current: 'overview', saved: true, windowKind }, slots: base })

  it('passes a group window through to the title tag and the rail tint', () => {
    const w = shellFor('group')
    expect(w.get('.nl-titlebar__scope').text()).toBe('GROUP')
    expect(w.find('.nl-titlebar--group').exists()).toBe(true)
    expect(w.find('.nl-rail').classes()).toContain('nl-rail--tinted')
  })

  it('leaves the rail untinted in a project window', () => {
    const w = shellFor('project')
    expect(w.get('.nl-titlebar__scope').text()).toBe('PROJECT')
    expect(w.find('.nl-titlebar--group').exists()).toBe(false)
    expect(w.find('.nl-rail').classes()).not.toContain('nl-rail--tinted')
  })
})

describe('AppShell sidebar foot', () => {
  const foot = { sidebar: '<div>SIDEBAR_SLOT</div>', 'sidebar-foot': '<div>FOOT_SLOT</div>', default: '<div>MAIN_SLOT</div>' }

  it('renders the foot after the sidebar aside, so teleported content stays inside the aside', () => {
    const w = mount(AppShell, { props: { navTop, navBottom, current: 'db', saved: true }, slots: foot })
    const aside = w.get('aside#shell-sidebar')
    const footEl = w.get('.nl-shell__sidebar-foot')
    expect(aside.text()).toContain('SIDEBAR_SLOT')
    expect(aside.text()).not.toContain('FOOT_SLOT')
    expect(footEl.text()).toContain('FOOT_SLOT')
    expect(aside.element.nextElementSibling).toBe(footEl.element)
  })

  it('narrows the pane for a slim sidebar', () => {
    const slim = mount(AppShell, { props: { navTop, navBottom, current: 'timeline', saved: true, sidebarSlim: true }, slots: foot })
    expect(slim.get('.nl-pane__handle').attributes('aria-valuemax')).toBe('200')
    const wide = mount(AppShell, { props: { navTop, navBottom, current: 'db', saved: true }, slots: foot })
    expect(wide.get('.nl-pane__handle').attributes('aria-valuemax')).toBe('264')
  })

  it('renders no foot when the slot is not given', () => {
    const w = mount(AppShell, {
      props: { navTop, navBottom, current: 'db', saved: true },
      slots: { sidebar: '<div>SIDEBAR_SLOT</div>', default: '<div>MAIN_SLOT</div>' },
    })
    expect(w.find('.nl-shell__sidebar-foot').exists()).toBe(false)
  })
})
