import { createPinia, setActivePinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Comment, defineComponent, h, nextTick } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'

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
import shellSource from './AppShell.vue?raw'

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
    expect(wrapper.find('nav').element.style.display).toBe('none')
    expect(wrapper.find<HTMLElement>('.nl-pane').element.style.display).toBe('none')
    expect(wrapper.find<HTMLElement>('aside[aria-label^="檢視面板"]').element.style.display).toBe('none')
    expect(wrapper.find('main').element).toBe(main)
    expect(wrapper.text()).toContain('MAIN_SLOT')

    await wrapper.setProps({ focus: false })
    expect(wrapper.find('header').element.style.display).toBe('')
  })

  it('lifts the status bar above focus mode, so its message still shows', async () => {
    useSettingsStore().focusStatusBar = 'always'
    const wrapper = mountShell()
    expect(wrapper.find('footer.nl-status').exists()).toBe(true)

    await wrapper.setProps({ focus: true })
    const lifted = document.body.querySelector(':scope > footer.nl-status')
    expect(lifted?.classList.contains('nl-status--over')).toBe(true)
    expect(wrapper.find('footer.nl-status').exists()).toBe(false)

    await wrapper.setProps({ focus: false })
    expect(wrapper.find('footer.nl-status').exists()).toBe(true)
    expect(document.body.querySelector(':scope > footer.nl-status')).toBeNull()
    wrapper.unmount()
  })

  it('shows the status bar in focus mode as the setting says', async () => {
    const wrapper = mountShell({ focus: true })
    const bar = () => document.body.querySelector<HTMLElement>(':scope > footer.nl-status')!
    const settings = useSettingsStore()
    const toast = useToastStore()
    expect(bar().style.display).toBe('none')
    toast.push('Disk full')
    await nextTick()
    expect(bar().style.display).toBe('')
    settings.focusStatusBar = 'never'
    await nextTick()
    expect(bar().style.display).toBe('none')
    toast.clear()
    settings.focusStatusBar = 'always'
    await nextTick()
    expect(bar().style.display).toBe('')
    await wrapper.setProps({ focus: false })
    settings.focusStatusBar = 'never'
    await nextTick()
    expect(wrapper.find<HTMLElement>('footer.nl-status').element.style.display).toBe('')
    wrapper.unmount()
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
  const inspectorShown = (w: VueWrapper) => w.get<HTMLElement>('aside#shell-inspector').element.style.display !== 'none'

  it('hides the inspector when its slot is missing', () => {
    const w = mount(AppShell, { props: { navTop, navBottom, current: 'overview', saved: true }, slots: base })
    expect(inspectorShown(w)).toBe(false)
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
      expect(inspectorShown(w)).toBe(false)
    }
  })

  it('shows the inspector when its slot has content', () => {
    const w = mountShell()
    expect(inspectorShown(w)).toBe(true)
    expect(w.text()).toContain('INSPECTOR_SLOT')
  })

  it('shows the inspector when persistent even with an empty slot', () => {
    const w = mount(AppShell, {
      props: { navTop, navBottom, current: 'overview', saved: true, inspectorPersistent: true },
      slots: base,
    })
    expect(inspectorShown(w)).toBe(true)
  })

  it('shows the inspector when the page reports content, even when not persistent', () => {
    const w = mount(AppShell, {
      props: { navTop, navBottom, current: 'overview', saved: true, inspectorContent: true },
      slots: base,
    })
    expect(inspectorShown(w)).toBe(true)
  })

  it('keeps the inspector element mounted while hidden, so pages can teleport into it', async () => {
    const w = mount(AppShell, { props: { navTop, navBottom, current: 'overview', saved: true }, slots: base })
    await w.setProps({ inspectorPersistent: true })
    expect(inspectorShown(w)).toBe(true)
    await w.setProps({ inspectorPersistent: false })
    expect(inspectorShown(w)).toBe(false)
    expect(w.find('aside#shell-inspector').exists()).toBe(true)
  })

  it('offers a close button only when content shows without persistence', async () => {
    const closable = mount(AppShell, {
      props: { navTop, navBottom, current: 'overview', saved: true, inspectorContent: true },
      slots: base,
    })
    await closable.get('.nl-shell__inspector-close').trigger('click')
    expect(closable.emitted('close-inspector')).toHaveLength(1)

    const persistent = mount(AppShell, {
      props: { navTop, navBottom, current: 'overview', saved: true, inspectorContent: true, inspectorPersistent: true },
      slots: base,
    })
    expect(persistent.find('.nl-shell__inspector-close').exists()).toBe(false)
  })

  it('keeps the inspector hidden when showInspector is false, even if persistent', () => {
    const w = mountShell({ showInspector: false, inspectorPersistent: true })
    expect(w.find('#shell-inspector').exists()).toBe(false)
  })
})

describe('AppShell close bar', () => {
  it('pads the close button to the panel gutter, so it lines up with the panel content', () => {
    expect(shellSource).toMatch(/\.nl-shell__inspector-bar \{[^}]*padding: 4px var\(--space-4\) 0/)
  })
})

describe('AppShell one pane', () => {
  it('shows only the text or only the right panel when both do not fit', () => {
    expect(shellSource).toMatch(/\.nl-shell__body \{[^}]*container:\s*shell \/ inline-size/)
    const narrow = shellSource.slice(shellSource.indexOf('@container shell (max-width: 948px)'))
    expect(narrow).toMatch(/\.nl-shell--only-main \.nl-shell__inspector \{[^}]*display:\s*none/)
    expect(narrow).toMatch(/\.nl-shell--only-inspector \.nl-shell__main \{[^}]*display:\s*none/)
  })

  it('shows the right panel alone only while it shows at all, so the window never goes blank', () => {
    expect(mountShell({ onePane: 'inspector', inspectorPersistent: true }).classes()).toContain('nl-shell--only-inspector')
    const focusing = mountShell({ onePane: 'inspector', inspectorPersistent: true, focus: true }).classes()
    expect(focusing).toContain('nl-shell--only-main')
    expect(focusing).not.toContain('nl-shell--only-inspector')
    expect(mountShell({ onePane: 'main', inspectorPersistent: true }).classes()).toContain('nl-shell--only-main')
    const both = mountShell({ inspectorPersistent: true }).classes()
    expect(both).not.toContain('nl-shell--only-main')
    expect(both).not.toContain('nl-shell--only-inspector')
  })
})
