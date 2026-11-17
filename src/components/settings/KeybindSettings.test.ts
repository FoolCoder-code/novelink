import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { TIMELINE_KEEP_FINE, useKeybindsStore } from '@/stores/keybinds'
import { useToastStore } from '@/stores/toast'
import KeybindSettings from './KeybindSettings.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

function mountCard() {
  return mount(KeybindSettings, { attachTo: document.body })
}

const rowButton = (w: ReturnType<typeof mountCard>, index: number) => w.findAll('.nl-keybind__key')[index]!
const rowValue = (w: ReturnType<typeof mountCard>, index: number) => rowButton(w, index).text()
const announcement = (w: ReturnType<typeof mountCard>) => w.get('[aria-live="polite"]').text()

function press(element: Element, init: KeyboardEventInit) {
  element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  return flushPromises()
}

describe('KeybindSettings display', () => {
  it('builds each card from a panel, with the resets as ghost buttons and one shared look for the keys', () => {
    const wrapper = mountCard()
    expect(wrapper.findAll('[data-ui="panel"]')).toHaveLength(4)
    for (const reset of wrapper.findAll('.nl-keybind__reset')) expect(reset.attributes('data-ui')).toBe('button:ghost')
    for (const key of wrapper.findAll('.nl-keybind__key')) expect(key.attributes('data-ui')).toBe('button:secondary')
  })

  it('renders the Link picker card with three rows showing the defaults, and the Mention row last', () => {
    const wrapper = mountCard()
    expect(wrapper.get('h2').text()).toBe('連結選單 Link picker')
    const names = wrapper.findAll('.nl-keybind__name').map((n) => n.text())
    expect(names).toEqual([
      '向下移動 Move down',
      '向上移動 Move up',
      '確認 Confirm',
      '時間軸拖曳:保留較細單位 Timeline drag: keep finer units',
      '時間軸建立:保留目前單位 Timeline create: keep current scale',
      '切換到第 1 頁 Switch to page 1',
      '切換到第 2 頁 Switch to page 2',
      '切換到第 3 頁 Switch to page 3',
      '切換到第 4 頁 Switch to page 4',
      '切換到第 5 頁 Switch to page 5',
      '插入提及 Insert mention',
    ])
    expect([0, 1, 2].map((i) => rowValue(wrapper, i))).toEqual(['↓', '↑', 'Enter'])
  })

  it('renders a Timeline card whose rows show Alt and Shift by default', () => {
    const wrapper = mountCard()
    expect(wrapper.findAll('h2').map((h) => h.text())).toEqual(['連結選單 Link picker', '時間軸 Timeline', '頁面切換 Page switch', '提及 Mention'])
    expect(rowValue(wrapper, 3)).toBe('Alt')
    expect(rowValue(wrapper, 4)).toBe('Shift')
  })

  it('renders a Mention card whose insert row shows Ctrl + J by default', () => {
    const wrapper = mountCard()
    expect(rowValue(wrapper, 10)).toBe('Ctrl + J')
  })

  it('renders a Page switch card whose rows show Ctrl+1 to Ctrl+5', () => {
    const wrapper = mountCard()
    expect([5, 6, 7, 8, 9].map((i) => rowValue(wrapper, i))).toEqual(['Ctrl + 1', 'Ctrl + 2', 'Ctrl + 3', 'Ctrl + 4', 'Ctrl + 5'])
  })

  it('rebinds a page switch row from the captured key', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 9).trigger('click')
    await press(rowButton(wrapper, 9).element, { key: 'g', ctrlKey: true, altKey: true })
    expect(rowValue(wrapper, 9)).toBe('Ctrl + Alt + G')
    expect(useKeybindsStore().bindings['pageSwitch.5'].primary).toEqual({ key: 'g', ctrl: true, alt: true, shift: false, meta: false })
  })

  it('gives each row a reset button named after the row and one reset-all action', () => {
    const wrapper = mountCard()
    const resets = wrapper.findAll('.nl-keybind__reset')
    expect(resets).toHaveLength(12)
    expect(resets[0]!.attributes('aria-label')).toBe('向下移動 Move down 還原 Reset')
    expect(resets[3]!.attributes('aria-label')).toBe('時間軸拖曳:保留較細單位 Timeline drag: keep finer units 還原 Reset')
    expect(resets[4]!.attributes('aria-label')).toBe('時間軸建立:保留目前單位 Timeline create: keep current scale 還原 Reset')
    expect(resets[11]!.text()).toBe('全部還原 Reset all')
  })

})

describe('KeybindSettings key capture', () => {
  it('enters capture mode on click and announces it', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    expect(rowValue(wrapper, 0)).toContain('Press a key…')
    expect(rowButton(wrapper, 0).classes()).toContain('is-capturing')
    // Shown as pressed with the shared button's own pressed state, not a colour of its own.
    expect(rowButton(wrapper, 0).classes()).toContain('is-active')
    expect(rowButton(wrapper, 0).attributes('data-ui')).toBe('button:secondary')
    expect(announcement(wrapper)).toContain('Press a new key. Esc cancels.')
  })

  it('binds a captured key and announces the result', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'k' })
    expect(rowValue(wrapper, 0)).toBe('K')
    expect(announcement(wrapper)).toContain('Set to K.')
    expect(useKeybindsStore().keyMap.down).toEqual([{ key: 'k', ctrl: false, alt: false, shift: false, meta: false }])
    expect(setSetting).toHaveBeenCalledTimes(1)
  })

  it('captures a modifier combo as one binding', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 1).trigger('click')
    await press(rowButton(wrapper, 1).element, { key: 'k', ctrlKey: true })
    expect(rowValue(wrapper, 1)).toBe('Ctrl + K')
  })

  it('ignores modifier-only presses and keeps waiting', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'Control', ctrlKey: true })
    expect(rowButton(wrapper, 0).classes()).toContain('is-capturing')
    expect(useKeybindsStore().keyMap.down).toEqual([expect.objectContaining({ key: 'ArrowDown' })])
  })

  it('ignores IME composition events and keeps waiting', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'Enter', isComposing: true })
    expect(rowButton(wrapper, 0).classes()).toContain('is-capturing')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('Escape cancels capture and keeps the binding', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'Escape' })
    expect(rowValue(wrapper, 0)).toBe('↓')
    expect(rowButton(wrapper, 0).classes()).not.toContain('is-capturing')
    expect(announcement(wrapper)).toContain('Cancelled.')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('leaving the button cancels capture', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await rowButton(wrapper, 0).trigger('blur')
    expect(rowValue(wrapper, 0)).toBe('↓')
  })

  it('refuses a key used by another action and marks the row aria-invalid', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 1).trigger('click')
    await press(rowButton(wrapper, 1).element, { key: 'ArrowDown' })
    expect(rowValue(wrapper, 1)).toBe('↑')
    expect(rowButton(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(rowButton(wrapper, 1).classes()).toContain('is-invalid')
    expect(useToastStore().current?.kind).toBe('error')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('clears the invalid mark after a successful rebind', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 1).trigger('click')
    await press(rowButton(wrapper, 1).element, { key: 'ArrowDown' })
    await rowButton(wrapper, 1).trigger('click')
    await press(rowButton(wrapper, 1).element, { key: 'i' })
    expect(rowButton(wrapper, 1).attributes('aria-invalid')).toBeUndefined()
  })
})

describe('KeybindSettings reset', () => {
  it('a row reset restores that action and announces it', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'k' })
    await wrapper.findAll('.nl-keybind__reset')[0]!.trigger('click')
    await flushPromises()
    expect(rowValue(wrapper, 0)).toBe('↓')
    expect(announcement(wrapper)).toContain('Reset.')
  })

  it('reset all restores every row', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 0).trigger('click')
    await press(rowButton(wrapper, 0).element, { key: 'k' })
    await rowButton(wrapper, 1).trigger('click')
    await press(rowButton(wrapper, 1).element, { key: 'i' })
    await wrapper.findAll('.nl-keybind__reset')[11]!.trigger('click')
    await flushPromises()
    expect([0, 1, 2].map((i) => rowValue(wrapper, i))).toEqual(['↓', '↑', 'Enter'])
    expect(announcement(wrapper)).toContain('All reset.')
  })
})

describe('KeybindSettings timeline row', () => {
  it('binds a modifier key pressed alone and shows its name', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 3).trigger('click')
    await press(rowButton(wrapper, 3).element, { key: 'Control', ctrlKey: true })
    expect(rowValue(wrapper, 3)).toBe('Ctrl')
    expect(useKeybindsStore().bindings[TIMELINE_KEEP_FINE].primary).toEqual({ key: 'Control', ctrl: false, alt: false, shift: false, meta: false })
    expect(setSetting).toHaveBeenCalledTimes(1)
  })

  it('refuses a key that is not a modifier and keeps the previous binding', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 3).trigger('click')
    await press(rowButton(wrapper, 3).element, { key: 'k' })
    expect(rowValue(wrapper, 3)).toBe('Alt')
    expect(rowButton(wrapper, 3).attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.kind).toBe('error')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('refuses a combo such as Alt with a key', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 3).trigger('click')
    await press(rowButton(wrapper, 3).element, { key: 'j', altKey: true })
    expect(rowValue(wrapper, 3)).toBe('Alt')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('resets to Alt after a rebind', async () => {
    const wrapper = mountCard()
    await rowButton(wrapper, 3).trigger('click')
    await press(rowButton(wrapper, 3).element, { key: 'Shift', shiftKey: true })
    await wrapper.findAll('.nl-keybind__reset')[3]!.trigger('click')
    await flushPromises()
    expect(rowValue(wrapper, 3)).toBe('Alt')
  })
})
