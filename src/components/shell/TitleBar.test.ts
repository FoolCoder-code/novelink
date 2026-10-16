import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const win = vi.hoisted(() => ({
  minimize: vi.fn(() => Promise.resolve()),
  toggleMaximize: vi.fn(() => Promise.resolve()),
  close: vi.fn(() => Promise.resolve()),
  isMaximized: vi.fn(() => Promise.resolve(false)),
  onResized: vi.fn(() => Promise.resolve(() => {})),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => win,
}))

import TitleBar from './TitleBar.vue'

describe('TitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    win.isMaximized.mockResolvedValue(false)
  })

  it('marks the root as a Tauri drag region', () => {
    const wrapper = mount(TitleBar)
    expect(wrapper.attributes()).toHaveProperty('data-tauri-drag-region')
  })

  it('renders three window buttons with bilingual aria-labels', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    const buttons = wrapper.findAll('button')
    expect(buttons).toHaveLength(3)
    expect(buttons.map((b) => b.attributes('aria-label'))).toEqual([
      '最小化 Minimize',
      '最大化 Maximize',
      '關閉 Close',
    ])
    buttons.forEach((b) => expect(b.attributes('type')).toBe('button'))
  })

  it('calls minimize, toggleMaximize and close on the matching buttons', async () => {
    const wrapper = mount(TitleBar)
    await flushPromises()
    const [minimizeBtn, maximizeBtn, closeBtn] = wrapper.findAll('button')

    await minimizeBtn.trigger('click')
    expect(win.minimize).toHaveBeenCalledTimes(1)
    expect(win.toggleMaximize).not.toHaveBeenCalled()
    expect(win.close).not.toHaveBeenCalled()

    await maximizeBtn.trigger('click')
    expect(win.toggleMaximize).toHaveBeenCalledTimes(1)

    await closeBtn.trigger('click')
    expect(win.close).toHaveBeenCalledTimes(1)
  })

  it('shows the restore label when the window is maximized', async () => {
    win.isMaximized.mockResolvedValue(true)
    const wrapper = mount(TitleBar)
    await flushPromises()
    expect(wrapper.findAll('button')[1].attributes('aria-label')).toBe('還原 Restore')
  })

  it('renders the scope label only when the scope prop is set', async () => {
    const withScope = mount(TitleBar, { props: { scope: 'GROUP' } })
    await flushPromises()
    expect(withScope.find('.nl-titlebar__scope').text()).toBe('GROUP')

    const withoutScope = mount(TitleBar)
    await flushPromises()
    expect(withoutScope.find('.nl-titlebar__scope').exists()).toBe(false)
  })
})
