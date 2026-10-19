import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PICKER_KEY_MAP, pickerAction, setPickerKeyMap } from './pickerKeys'
import { type Descriptor, useKeybindsStore } from '@/stores/keybinds'

vi.mock('@/api/registry')

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, ...init })
}

function ctrl(key: string): Descriptor {
  return { key, ctrl: true, alt: false, shift: false, meta: false }
}

beforeEach(() => setActivePinia(createPinia()))

afterEach(() => setPickerKeyMap())

describe('pickerAction defaults', () => {
  it('maps Ctrl+J to insert, the one action that works with the picker closed', () => {
    expect(pickerAction(press('j', { ctrlKey: true }))).toBe('insert')
    expect(pickerAction(press('j'))).toBeNull()
  })

  it('maps the arrows, Enter and Tab, and Escape', () => {
    expect(pickerAction(press('ArrowDown'))).toBe('down')
    expect(pickerAction(press('ArrowUp'))).toBe('up')
    expect(pickerAction(press('Enter'))).toBe('confirm')
    expect(pickerAction(press('Tab'))).toBe('confirm')
    expect(pickerAction(press('Escape'))).toBe('close')
  })

  it('returns null for other keys and for modified defaults', () => {
    expect(pickerAction(press('a'))).toBeNull()
    expect(pickerAction(press('constructor'))).toBeNull()
    expect(pickerAction(press('Enter', { shiftKey: true }))).toBeNull()
  })

  it('never reports an action during composition', () => {
    expect(pickerAction(press('Enter', { isComposing: true }))).toBeNull()
    expect(pickerAction(press('ArrowDown', { isComposing: true }))).toBeNull()
    expect(pickerAction(press('Escape', { isComposing: true }))).toBeNull()
  })
})

describe('setPickerKeyMap', () => {
  it('replaces the map, so keys outside it stop acting', () => {
    setPickerKeyMap({ down: [ctrl('j')], up: [], confirm: [], insert: [] })
    expect(pickerAction(press('j', { ctrlKey: true }))).toBe('down')
    expect(pickerAction(press('ArrowDown'))).toBeNull()
    expect(pickerAction(press('Enter'))).toBeNull()
  })

  it('restores the defaults when called without a map', () => {
    setPickerKeyMap({ down: [ctrl('j')], up: [], confirm: [], insert: [] })
    setPickerKeyMap()
    expect(pickerAction(press('Enter'))).toBe('confirm')
    expect(pickerAction(press('j', { ctrlKey: true }))).toBe('insert')
    expect(DEFAULT_PICKER_KEY_MAP.confirm.map((d) => d.key)).toEqual(['Enter', 'Tab'])
  })

  it('keeps Escape closing even when the map lacks it', () => {
    setPickerKeyMap({ down: [], up: [], confirm: [], insert: [] })
    expect(pickerAction(press('Escape'))).toBe('close')
  })
})

describe('pickerAction with store rebinding', () => {
  it('recognizes the rebound key and drops the old one', async () => {
    const store = useKeybindsStore()
    expect(await store.setPrimary('linkPickerDown', ctrl('k'))).toBe(true)
    setPickerKeyMap(store.keyMap)
    expect(pickerAction(press('k', { ctrlKey: true }))).toBe('down')
    expect(pickerAction(press('ArrowDown'))).toBeNull()
  })

  it('restores the default keys after resetAll', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerConfirm', ctrl('e'))
    setPickerKeyMap(store.keyMap)
    expect(pickerAction(press('e', { ctrlKey: true }))).toBe('confirm')
    expect(pickerAction(press('Enter'))).toBeNull()
    await store.resetAll()
    setPickerKeyMap(store.keyMap)
    expect(pickerAction(press('Enter'))).toBe('confirm')
    expect(pickerAction(press('e', { ctrlKey: true }))).toBeNull()
  })

  it('keeps the Tab secondary confirm after rebinding the primary', async () => {
    const store = useKeybindsStore()
    await store.setPrimary('linkPickerConfirm', ctrl('e'))
    setPickerKeyMap(store.keyMap)
    expect(pickerAction(press('Tab'))).toBe('confirm')
  })
})
