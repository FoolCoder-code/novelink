import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useEditorDefaultsStore } from './editorDefaults'
import { EDITOR_FONT_SIZES, editorMetrics, useEditorFontSizeStore } from './editorFontSize'

const root = () => document.documentElement.style

beforeEach(() => {
  localStorage.clear()
  for (const name of ['--editor-font-size', '--editor-line-height', '--editor-focus-font-size', '--editor-focus-line-height']) {
    root().removeProperty(name)
  }
  setActivePinia(createPinia())
})

it('defaults to the medium step: 17px prose and 19px focus, with today’s line heights', () => {
  const store = useEditorFontSizeStore()
  expect(store.choice).toBe('medium')
  expect(root().getPropertyValue('--editor-font-size')).toBe('17px')
  expect(root().getPropertyValue('--editor-line-height')).toBe('30px')
  expect(root().getPropertyValue('--editor-focus-font-size')).toBe('19px')
  expect(root().getPropertyValue('--editor-focus-line-height')).toBe('34px')
  expect(localStorage.getItem('novelink.editorFontSize')).toBe('medium')
})

it('has four prose steps from 15px to 21px', () => {
  expect(EDITOR_FONT_SIZES.map((step) => step.size)).toEqual([15, 17, 19, 21])
})

it('scales the line height with the prose size and focus adds 2px', () => {
  expect(editorMetrics(15)).toEqual({ size: 15, lineHeight: 26, focusSize: 17, focusLineHeight: 30 })
  expect(editorMetrics(17)).toEqual({ size: 17, lineHeight: 30, focusSize: 19, focusLineHeight: 34 })
  expect(editorMetrics(21)).toEqual({ size: 21, lineHeight: 37, focusSize: 23, focusLineHeight: 41 })
})

it('sets the line height of the medium step from the editor setting, and scales the others and focus from it', () => {
  expect(editorMetrics(17, 24)).toEqual({ size: 17, lineHeight: 24, focusSize: 19, focusLineHeight: 27 })
  expect(editorMetrics(21, 36)).toEqual({ size: 21, lineHeight: 44, focusSize: 23, focusLineHeight: 49 })
})

it('follows the editor line height setting', async () => {
  useEditorFontSizeStore()
  useEditorDefaultsStore().lineHeight = 36
  await nextTick()
  expect(root().getPropertyValue('--editor-line-height')).toBe('36px')
  expect(root().getPropertyValue('--editor-focus-line-height')).toBe('41px')
})

it('applies the saved step as soon as the store is created', () => {
  localStorage.setItem('novelink.editorFontSize', 'extraLarge')
  useEditorFontSizeStore()
  expect(root().getPropertyValue('--editor-font-size')).toBe('21px')
  expect(root().getPropertyValue('--editor-focus-font-size')).toBe('23px')
})

it('falls back to the medium step when the saved value is unknown', () => {
  localStorage.setItem('novelink.editorFontSize', '99px')
  const store = useEditorFontSizeStore()
  expect(store.choice).toBe('medium')
  expect(root().getPropertyValue('--editor-font-size')).toBe('17px')
})

it('persists and applies every change', async () => {
  const store = useEditorFontSizeStore()
  store.choice = 'small'
  await nextTick()
  expect(root().getPropertyValue('--editor-font-size')).toBe('15px')
  expect(root().getPropertyValue('--editor-line-height')).toBe('26px')
  expect(localStorage.getItem('novelink.editorFontSize')).toBe('small')
})

it('leaves the interface scale key alone', () => {
  localStorage.setItem('novelink.fontScale', 'large')
  useEditorFontSizeStore()
  expect(localStorage.getItem('novelink.fontScale')).toBe('large')
})
