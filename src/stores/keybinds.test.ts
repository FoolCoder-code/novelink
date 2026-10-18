import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import {
  type Descriptor,
  describeKeyEvent,
  formatKeybind,
  isReservedKeybind,
  linkPickerKeyMap,
  matchesKeybind,
  useKeybindsStore,
} from './keybinds'

vi.mock('@/api/registry')

const plain = (key: string): Descriptor => ({ key, ctrl: false, alt: false, shift: false, meta: false })

function keyEvent(key: string, init: KeyboardEventInit = {}, extra: Record<string, unknown> = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, ...init })
  for (const [name, value] of Object.entries(extra)) Object.defineProperty(event, name, { value })
  return event
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('keybinds defaults', () => {
  it('binds ArrowDown, ArrowUp and Enter, with Tab as the confirm secondary', () => {
    const map = useKeybindsStore().keyMap
    expect(map.down).toEqual([plain('ArrowDown')])
    expect(map.up).toEqual([plain('ArrowUp')])
    expect(map.confirm).toEqual([plain('Enter'), plain('Tab')])
  })

  it('linkPickerKeyMap() returns the same shape as the store keyMap', () => {
    useKeybindsStore()
    expect(linkPickerKeyMap()).toEqual({
      down: [plain('ArrowDown')],
      up: [plain('ArrowUp')],
      confirm: [plain('Enter'), plain('Tab')],
    })
  })
})

describe('rebinding', () => {
  it('replaces the primary binding and keeps the map in sync', async () => {
    const store = useKeybindsStore()
    const ctrlJ: Descriptor = { ...plain('j'), ctrl: true }
    expect(await store.setPrimary('linkPickerDown', ctrlJ)).toBe(true)
    expect(store.keyMap.down).toEqual([ctrlJ])
    expect(linkPickerKeyMap().down).toEqual([ctrlJ])
    expect(setSetting).toHaveBeenCalledTimes(1)
  })

  it('keeps the confirm Tab secondary when the primary is rebound', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerConfirm', { ...plain('k'), shift: true })).toBe(true)
    expect(store.keyMap.confirm).toEqual([{ ...plain('k'), shift: true }, plain('Tab')])
  })
})

describe('conflict refusal', () => {
  it('refuses a key already used by another action with one toast and aria-invalid state', async () => {
    const store = useKeybindsStore()
    const toast = useToastStore()
    expect(await store.setPrimary('linkPickerUp', plain('ArrowDown'))).toBe(false)
    expect(store.bindings.linkPickerUp.primary).toEqual(plain('ArrowUp'))
    expect(store.invalid).toBe('linkPickerUp')
    expect(toast.current?.kind).toBe('error')
    expect(toast.current?.text).toBe('「↓」已用於「向下移動 Move down」。 "↓" is already used by "向下移動 Move down".')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('refuses a key that is a secondary of another action', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', plain('Tab'))).toBe(false)
    expect(store.invalid).toBe('linkPickerDown')
  })

  it('clears aria-invalid after a successful change', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerUp', plain('ArrowDown'))
    expect(await store.setPrimary('linkPickerUp', plain('k'))).toBe(true)
    expect(store.invalid).toBeNull()
  })

  it('refuses reserved keys: Escape, bare Tab and IME placeholders', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', plain('Escape'))).toBe(false)
    expect(await store.setPrimary('linkPickerDown', plain('Tab'))).toBe(false)
    expect(await store.setPrimary('linkPickerDown', plain('Process'))).toBe(false)
    expect(useToastStore().current?.text).toBe('「Process」不能用作快捷鍵。 "Process" cannot be used as a keybind.')
  })

  it('allows Tab with a modifier', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', { ...plain('Tab'), ctrl: true })).toBe(true)
  })

  it('refuses a reset that would collide with a key another action now uses', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerConfirm', { ...plain('j'), ctrl: true })
    await store.setPrimary('linkPickerDown', plain('Enter'))
    expect(await store.resetKeybind('linkPickerConfirm')).toBe(false)
    expect(store.invalid).toBe('linkPickerConfirm')
  })

  it('reports a failed write and rolls back the change', async () => {
    const store = useKeybindsStore()
    vi.mocked(setSetting).mockRejectedValueOnce({ code: 'sqlite', message: 'db busy' })
    expect(await store.setPrimary('linkPickerDown', plain('k'))).toBe(false)
    expect(store.bindings.linkPickerDown.primary).toEqual(plain('ArrowDown'))
    expect(useToastStore().current?.text).toBe('db busy')
  })
})

describe('reset', () => {
  it('resets one action to its default primary and secondary', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerConfirm', { ...plain('j'), ctrl: true })
    expect(await store.resetKeybind('linkPickerConfirm')).toBe(true)
    expect(store.keyMap.confirm).toEqual([plain('Enter'), plain('Tab')])
  })

  it('leaves the other actions alone when resetting one', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerDown', plain('k'))
    await store.setPrimary('linkPickerUp', plain('i'))
    await store.resetKeybind('linkPickerUp')
    expect(store.keyMap.down).toEqual([plain('k')])
    expect(store.keyMap.up).toEqual([plain('ArrowUp')])
  })

  it('resetAll restores every default and persists it', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerDown', plain('k'))
    await store.setPrimary('linkPickerUp', plain('i'))
    expect(await store.resetAll()).toBe(true)
    expect(store.keyMap).toEqual({
      down: [plain('ArrowDown')],
      up: [plain('ArrowUp')],
      confirm: [plain('Enter'), plain('Tab')],
    })
    expect(JSON.parse(vi.mocked(setSetting).mock.calls.at(-1)![1])).toEqual(store.bindings)
  })
})

describe('persistence', () => {
  it('writes the bindings under one registry key', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerDown', plain('k'))
    expect(setSetting).toHaveBeenCalledWith('keybinds.linkPicker', JSON.stringify(store.bindings))
  })

  it('loads a saved map', async () => {
    const saved = { ...JSON.parse(JSON.stringify(useKeybindsStore().bindings)) }
    saved.linkPickerDown.primary = { ...plain('j'), ctrl: true }
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('keybinds.linkPicker')
    expect(store.keyMap.down).toEqual([{ ...plain('j'), ctrl: true }])
  })

  it('falls back to defaults for corrupt JSON', async () => {
    vi.mocked(getSetting).mockResolvedValue('{not json')
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
  })

  it('falls back to defaults when a read fails', async () => {
    vi.mocked(getSetting).mockRejectedValue({ code: 'sqlite', message: 'db busy' })
    const store = useKeybindsStore()
    await expect(store.load()).resolves.toBeUndefined()
    expect(store.keyMap.confirm).toEqual([plain('Enter'), plain('Tab')])
  })

  it('falls back to defaults when the saved map has a conflict or a reserved key', async () => {
    const saved = JSON.parse(JSON.stringify(useKeybindsStore().bindings))
    saved.linkPickerUp.primary = plain('ArrowDown')
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.up).toEqual([plain('ArrowUp')])
  })

  it('ignores malformed descriptors and keeps the default for that action', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ linkPickerDown: { primary: { key: 3 } } }))
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
  })
})

describe('describeKeyEvent and matchesKeybind', () => {
  it('matches a plain key only without modifiers', () => {
    expect(matchesKeybind(keyEvent('ArrowDown'), plain('ArrowDown'))).toBe(true)
    expect(matchesKeybind(keyEvent('ArrowDown', { shiftKey: true }), plain('ArrowDown'))).toBe(false)
  })

  it('matches a modifier combo exactly', () => {
    const ctrlJ = { ...plain('j'), ctrl: true }
    expect(matchesKeybind(keyEvent('j', { ctrlKey: true }), ctrlJ)).toBe(true)
    expect(matchesKeybind(keyEvent('J', { ctrlKey: true, shiftKey: true }), ctrlJ)).toBe(false)
    expect(matchesKeybind(keyEvent('j'), ctrlJ)).toBe(false)
  })

  it('treats letters case-insensitively with Shift as a flag', () => {
    const shiftJ = { ...plain('j'), shift: true }
    expect(describeKeyEvent(keyEvent('J', { shiftKey: true }))).toEqual(shiftJ)
    expect(matchesKeybind(keyEvent('J', { shiftKey: true }), shiftJ)).toBe(true)
  })

  it('ignores modifier-only keydowns', () => {
    expect(describeKeyEvent(keyEvent('Control', { ctrlKey: true }))).toBeNull()
  })

  it('never matches IME composition events', () => {
    expect(matchesKeybind(keyEvent('Enter', { isComposing: true }), plain('Enter'))).toBe(false)
    expect(matchesKeybind(keyEvent('Enter', {}, { keyCode: 229 }), plain('Enter'))).toBe(false)
    expect(describeKeyEvent(keyEvent('j', { isComposing: true }))).toBeNull()
  })
})

describe('formatKeybind', () => {
  it('shows arrows as glyphs', () => {
    expect(formatKeybind(plain('ArrowDown'))).toBe('↓')
    expect(formatKeybind(plain('ArrowUp'))).toBe('↑')
  })

  it('joins modifiers and an uppercase letter', () => {
    expect(formatKeybind({ ...plain('j'), ctrl: true })).toBe('Ctrl + J')
  })

  it('orders Ctrl, Alt, Shift, Meta before the key', () => {
    expect(formatKeybind({ key: 'ArrowUp', ctrl: true, alt: true, shift: true, meta: true })).toBe(
      'Ctrl + Alt + Shift + Meta + ↑',
    )
  })

  it('names Enter, Tab and Space', () => {
    expect(formatKeybind(plain('Enter'))).toBe('Enter')
    expect(formatKeybind({ ...plain('Tab'), ctrl: true })).toBe('Ctrl + Tab')
    expect(formatKeybind(plain(' '))).toBe('Space')
  })

  it('marks Escape and bare Tab as reserved', () => {
    expect(isReservedKeybind(plain('Escape'))).toBe(true)
    expect(isReservedKeybind(plain('Tab'))).toBe(true)
    expect(isReservedKeybind({ ...plain('Escape'), ctrl: true })).toBe(true)
    expect(isReservedKeybind(plain('Enter'))).toBe(false)
  })
})
