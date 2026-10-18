export type PickerAction = 'down' | 'up' | 'confirm' | 'close'
export type PickerKeyMap = Readonly<Record<string, PickerAction>>

/** Tab confirms like Enter, so a picker choice never moves focus away by accident. */
export const DEFAULT_PICKER_KEY_MAP: PickerKeyMap = {
  ArrowDown: 'down',
  ArrowUp: 'up',
  Enter: 'confirm',
  Tab: 'confirm',
  Escape: 'close',
}

let keyMap: PickerKeyMap = DEFAULT_PICKER_KEY_MAP

/** Replaces the whole map. Called without an argument, it restores the defaults. */
export function setPickerKeyMap(map: PickerKeyMap = DEFAULT_PICKER_KEY_MAP): void {
  keyMap = map
}

/** The picker action for a key press, or null. Composition keys never trigger one. */
export function pickerAction(event: KeyboardEvent): PickerAction | null {
  if (event.isComposing) return null
  return Object.prototype.hasOwnProperty.call(keyMap, event.key) ? keyMap[event.key] : null
}
