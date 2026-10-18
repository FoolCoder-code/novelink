import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PICKER_KEY_MAP, pickerAction, setPickerKeyMap } from './pickerKeys'

function press(key: string, isComposing = false): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, isComposing })
}

afterEach(() => setPickerKeyMap())

describe('pickerAction defaults', () => {
  it('maps the arrows, Enter and Tab, and Escape', () => {
    expect(pickerAction(press('ArrowDown'))).toBe('down')
    expect(pickerAction(press('ArrowUp'))).toBe('up')
    expect(pickerAction(press('Enter'))).toBe('confirm')
    expect(pickerAction(press('Tab'))).toBe('confirm')
    expect(pickerAction(press('Escape'))).toBe('close')
  })

  it('returns null for other keys', () => {
    expect(pickerAction(press('a'))).toBeNull()
    expect(pickerAction(press('constructor'))).toBeNull()
  })

  it('never reports an action during composition', () => {
    expect(pickerAction(press('Enter', true))).toBeNull()
    expect(pickerAction(press('ArrowDown', true))).toBeNull()
  })
})

describe('setPickerKeyMap', () => {
  it('replaces the map, so keys outside it stop acting', () => {
    setPickerKeyMap({ j: 'down', k: 'up' })
    expect(pickerAction(press('j'))).toBe('down')
    expect(pickerAction(press('Enter'))).toBeNull()
  })

  it('restores the defaults when called without a map', () => {
    setPickerKeyMap({ j: 'down' })
    setPickerKeyMap()
    expect(pickerAction(press('Enter'))).toBe('confirm')
    expect(DEFAULT_PICKER_KEY_MAP.Escape).toBe('close')
  })
})
