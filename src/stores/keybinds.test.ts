import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import {
  type Descriptor,
  type KeybindAction,
  describeCaptureKey,
  describeKeyEvent,
  defaultKeybinds,
  describeModifierKey,
  formatKeybind,
  isKeybindHeld,
  isReservedKeybind,
  linkPickerKeyMap,
  matchesKeybind,
  TIMELINE_CREATE_KEEP_SCALE,
  TIMELINE_KEEP_FINE,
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

  it('binds Ctrl+1 to Ctrl+5 to the five page switches in nav order', () => {
    const map = defaultKeybinds()
    for (const position of [1, 2, 3, 4, 5]) {
      expect(map[`pageSwitch.${position}` as KeybindAction].primary).toEqual({ ...plain(String(position)), ctrl: true })
    }
  })

  it('refuses a page switch key already used by a link picker action', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', { ...plain('1'), ctrl: true })).toBe(false)
    expect(store.bindings.linkPickerDown.primary).toEqual(plain('ArrowDown'))
  })

  it('linkPickerKeyMap() returns the same shape as the store keyMap', () => {
    useKeybindsStore()
    expect(linkPickerKeyMap()).toEqual({
      down: [plain('ArrowDown')],
      up: [plain('ArrowUp')],
      confirm: [plain('Enter'), plain('Tab')],
      insert: [{ ...plain('j'), ctrl: true }],
    })
  })
})

describe('rebinding', () => {
  it('replaces the primary binding and keeps the map in sync', async () => {
    const store = useKeybindsStore()
    const ctrlJ: Descriptor = { ...plain('k'), ctrl: true }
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
    await store.setPrimary('linkPickerConfirm', { ...plain('k'), ctrl: true })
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
    await store.setPrimary('linkPickerConfirm', { ...plain('k'), ctrl: true })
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
      insert: [{ ...plain('j'), ctrl: true }],
    })
    expect(JSON.parse(vi.mocked(setSetting).mock.calls.at(-1)![1])).toEqual(store.bindings)
  })
})

describe('persistence', () => {
  it('writes the bindings under one registry key', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerDown', plain('k'))
    expect(setSetting).toHaveBeenCalledWith('keybinds', JSON.stringify(store.bindings))
  })

  it('loads a saved map', async () => {
    const saved = { ...JSON.parse(JSON.stringify(useKeybindsStore().bindings)) }
    saved.linkPickerDown.primary = { ...plain('k'), ctrl: true }
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('keybinds')
    expect(store.keyMap.down).toEqual([{ ...plain('k'), ctrl: true }])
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

  it('resets only the conflicting action and keeps the other saved bindings', async () => {
    const saved = JSON.parse(JSON.stringify(defaultKeybinds()))
    saved[TIMELINE_KEEP_FINE].primary = plain('Shift')
    saved.linkPickerDown.primary = { ...plain('k'), ctrl: true }
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
    expect(store.bindings[TIMELINE_CREATE_KEEP_SCALE].primary).toEqual(plain('Shift'))
    expect(store.bindings.linkPickerDown.primary).toEqual({ ...plain('k'), ctrl: true })
  })

  it('resets only the action holding a reserved key', async () => {
    const saved = JSON.parse(JSON.stringify(defaultKeybinds()))
    saved.linkPickerUp.primary = plain('Tab')
    saved.linkPickerDown.primary = { ...plain('k'), ctrl: true }
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(store.bindings.linkPickerUp.primary).toEqual(plain('ArrowUp'))
    expect(store.bindings.linkPickerDown.primary).toEqual({ ...plain('k'), ctrl: true })
  })

  it('ignores malformed descriptors and keeps the default for that action', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify({ linkPickerDown: { primary: { key: 3 } } }))
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
  })
})

describe('legacy keybinds.linkPicker migration', () => {
  const ctrlJ = { ...plain('k'), ctrl: true }
  const legacyJson = JSON.stringify({ linkPickerDown: { primary: ctrlJ, secondary: [] } })
  const stored = (values: Record<string, string>) =>
    vi.mocked(getSetting).mockImplementation(async (key: string) => values[key] ?? null)

  it('writes nothing on a fresh install and keeps the defaults', async () => {
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('copies a legacy-only value to the new key, and later edits write only the new key', async () => {
    stored({ 'keybinds.linkPicker': legacyJson })
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([ctrlJ])
    expect(setSetting).toHaveBeenCalledTimes(1)
    expect(setSetting).toHaveBeenCalledWith('keybinds', JSON.stringify(store.bindings))

    vi.mocked(setSetting).mockClear()
    await store.setPrimary('linkPickerUp', plain('k'))
    expect(setSetting).toHaveBeenCalledTimes(1)
    expect(vi.mocked(setSetting).mock.calls[0]![0]).toBe('keybinds')
    expect(vi.mocked(setSetting).mock.calls.map(([key]) => key)).not.toContain('keybinds.linkPicker')
  })

  it('uses the new key and ignores the legacy key when both exist', async () => {
    const newer = JSON.stringify({ linkPickerDown: { primary: plain('j'), secondary: [] } })
    stored({ keybinds: newer, 'keybinds.linkPicker': legacyJson })
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('j')])
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('writes the defaults to the new key when the legacy value is corrupt', async () => {
    stored({ 'keybinds.linkPicker': '{not json' })
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
    expect(setSetting).toHaveBeenCalledWith('keybinds', JSON.stringify(defaultKeybinds()))
  })

  it('keeps the migrated value for this session when the copy fails', async () => {
    stored({ 'keybinds.linkPicker': legacyJson })
    vi.mocked(setSetting).mockRejectedValueOnce({ code: 'sqlite', message: 'db busy' })
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([ctrlJ])
  })

  it('resets to defaults in the new key and leaves the legacy key untouched', async () => {
    stored({ 'keybinds.linkPicker': legacyJson })
    const store = useKeybindsStore()
    await store.load()
    expect(await store.resetAll()).toBe(true)
    expect(setSetting).toHaveBeenLastCalledWith('keybinds', JSON.stringify(defaultKeybinds()))
    expect(vi.mocked(setSetting).mock.calls.map(([key]) => key)).not.toContain('keybinds.linkPicker')

    stored({ keybinds: JSON.stringify(defaultKeybinds()), 'keybinds.linkPicker': legacyJson })
    setActivePinia(createPinia())
    const reloaded = useKeybindsStore()
    await reloaded.load()
    expect(reloaded.keyMap.down).toEqual([plain('ArrowDown')])
  })

  it('resets one action and writes the whole map to the new key', async () => {
    stored({ 'keybinds.linkPicker': legacyJson })
    const store = useKeybindsStore()
    await store.load()
    expect(await store.resetKeybind('linkPickerDown')).toBe(true)
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
    expect(vi.mocked(setSetting).mock.calls.at(-1)![0]).toBe('keybinds')
  })
})

describe('describeKeyEvent and matchesKeybind', () => {
  it('matches a plain key only without modifiers', () => {
    expect(matchesKeybind(keyEvent('ArrowDown'), plain('ArrowDown'))).toBe(true)
    expect(matchesKeybind(keyEvent('ArrowDown', { shiftKey: true }), plain('ArrowDown'))).toBe(false)
  })

  it('matches a modifier combo exactly', () => {
    const ctrlJ = { ...plain('k'), ctrl: true }
    expect(matchesKeybind(keyEvent('k', { ctrlKey: true }), ctrlJ)).toBe(true)
    expect(matchesKeybind(keyEvent('K', { ctrlKey: true, shiftKey: true }), ctrlJ)).toBe(false)
    expect(matchesKeybind(keyEvent('k'), ctrlJ)).toBe(false)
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

describe('timeline keep-finer keybind', () => {
  it('defaults to Alt pressed alone', () => {
    expect(useKeybindsStore().bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
    expect(formatKeybind(plain('Alt'))).toBe('Alt')
    expect(formatKeybind(plain('Control'))).toBe('Ctrl')
  })

  it('captures a modifier key alone, and only for the modifier-only action', () => {
    expect(describeModifierKey(keyEvent('Alt', { altKey: true }))).toEqual(plain('Alt'))
    expect(describeModifierKey(keyEvent('a'))).toBeNull()
    expect(describeCaptureKey(keyEvent('Alt', { altKey: true }), TIMELINE_KEEP_FINE)).toEqual(plain('Alt'))
    expect(describeCaptureKey(keyEvent('Alt', { altKey: true }), 'linkPickerDown')).toBeNull()
    expect(describeCaptureKey(keyEvent('k'), TIMELINE_KEEP_FINE)).toEqual(plain('k'))
  })

  it('reads a held modifier from the flags and never holds a non-modifier', () => {
    const flags = (init: Partial<Record<'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey', boolean>>) => ({
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      ...init,
    })
    expect(isKeybindHeld(plain('Alt'), flags({ altKey: true }))).toBe(true)
    expect(isKeybindHeld(plain('Alt'), flags({ ctrlKey: true }))).toBe(false)
    expect(isKeybindHeld(plain('Control'), flags({ ctrlKey: true }))).toBe(true)
    expect(isKeybindHeld(plain('k'), flags({ altKey: true, ctrlKey: true, shiftKey: true, metaKey: true }))).toBe(false)
  })

  it('defaults create-drag to Shift and refuses Shift for keep-finer while it is held by create-drag', async () => {
    const store = useKeybindsStore()
    expect(store.bindings[TIMELINE_CREATE_KEEP_SCALE].primary).toEqual(plain('Shift'))
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, plain('Shift'))).toBe(false)
  })

  it('rebinds to another modifier and persists it under the same registry key', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, plain('Control'))).toBe(true)
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Control'))
    expect(JSON.parse(vi.mocked(setSetting).mock.calls.at(-1)![1])[TIMELINE_KEEP_FINE].primary).toEqual(plain('Control'))
  })

  it('refuses a combo or a plain key, with the invalid mark and an error toast', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, { ...plain('j'), alt: true })).toBe(false)
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, plain('k'))).toBe(false)
    expect(store.invalid).toBe(TIMELINE_KEEP_FINE)
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
    expect(useToastStore().current?.kind).toBe('error')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('refuses a modifier that a link picker action already uses, both ways', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', plain('Alt'))).toBe(false)
    expect(store.invalid).toBe('linkPickerDown')
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, plain('ArrowDown'))).toBe(false)
    expect(await store.setPrimary(TIMELINE_KEEP_FINE, plain('Control'))).toBe(true)
    expect(await store.setPrimary('linkPickerUp', plain('Control'))).toBe(false)
  })

  it('resets to Alt on its own and with reset all', async () => {
    const store = useKeybindsStore()
    await store.setPrimary(TIMELINE_KEEP_FINE, plain('Meta'))
    expect(await store.resetKeybind(TIMELINE_KEEP_FINE)).toBe(true)
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
    await store.setPrimary(TIMELINE_KEEP_FINE, plain('Control'))
    expect(await store.resetAll()).toBe(true)
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
  })

  it('loads an old saved map without the timeline key, keeping the saved link picker keys', async () => {
    const saved = JSON.parse(JSON.stringify(useKeybindsStore().bindings))
    saved.linkPickerDown.primary = plain('j')
    delete saved[TIMELINE_KEEP_FINE]
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(store.keyMap.down).toEqual([plain('j')])
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
  })

  it('loads a saved modifier and falls back to defaults when the saved timeline key is not a modifier', async () => {
    const saved = JSON.parse(JSON.stringify(useKeybindsStore().bindings))
    saved[TIMELINE_KEEP_FINE].primary = plain('Control')
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    const store = useKeybindsStore()
    await store.load()
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Control'))

    saved[TIMELINE_KEEP_FINE].primary = plain('k')
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(saved))
    await store.load()
    expect(store.bindings[TIMELINE_KEEP_FINE].primary).toEqual(plain('Alt'))
    expect(store.keyMap.down).toEqual([plain('ArrowDown')])
  })
})
