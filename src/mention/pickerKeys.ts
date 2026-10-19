import { type Descriptor, type LinkPickerKeyMap, matchesKeybind } from '@/stores/keybinds'

export type PickerAction = 'down' | 'up' | 'confirm' | 'close' | 'insert'

const plain = (key: string): Descriptor => ({ key, ctrl: false, alt: false, shift: false, meta: false })

/** Tab confirms like Enter, so a picker choice never moves focus away by accident. */
export const DEFAULT_PICKER_KEY_MAP: LinkPickerKeyMap = {
  down: [plain('ArrowDown')],
  up: [plain('ArrowUp')],
  confirm: [plain('Enter'), plain('Tab')],
  insert: [{ ...plain('j'), ctrl: true }],
}

let keyMap: LinkPickerKeyMap = DEFAULT_PICKER_KEY_MAP

/** Replaces the map from useKeybindsStore().keyMap. Called without an argument, it restores the defaults. */
export function setPickerKeyMap(map: LinkPickerKeyMap = DEFAULT_PICKER_KEY_MAP): void {
  keyMap = map
}

/** Escape always closes and is never rebound. IME composition never matches. */
export function pickerAction(event: KeyboardEvent): PickerAction | null {
  if (event.isComposing) return null
  if (event.key === 'Escape') return 'close'
  const matches = (descriptors: Descriptor[]) => descriptors.some((d) => matchesKeybind(event, d))
  if (matches(keyMap.down)) return 'down'
  if (matches(keyMap.up)) return 'up'
  if (matches(keyMap.confirm)) return 'confirm'
  if (matches(keyMap.insert)) return 'insert'
  return null
}
