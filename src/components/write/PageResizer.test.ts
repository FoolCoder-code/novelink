import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import PageResizer from './PageResizer.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

function mountBox() {
  const wrapper = mount({ components: { PageResizer }, template: '<div><div class="nl-scene"><div class="page"><PageResizer /></div></div></div>' })
  Object.defineProperty(wrapper.element, 'clientWidth', { value: 900 })
  const page = wrapper.find('.page').element
  Object.defineProperty(page, 'offsetWidth', { value: 640 })
  return wrapper
}
const drag = (wrapper: ReturnType<typeof mountBox>, handle: string, x: number, y: number) => {
  wrapper.find(handle).element.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 0, clientY: 0 }))
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }))
}

it('takes the width of a drag at once and stores it when the drag ends', () => {
  const settings = useSettingsStore()
  drag(mountBox(), '.nl-resize', 50, 120)
  expect(settings.editorWidth).toBe(740)
  expect(setSetting).not.toHaveBeenCalled()
  window.dispatchEvent(new MouseEvent('pointerup'))
  expect(vi.mocked(setSetting).mock.calls).toEqual([['editorWidth', '740']])
})

it('stays between the least width and the room there is', () => {
  const settings = useSettingsStore()
  drag(mountBox(), '.nl-resize', 900, 0)
  expect(settings.editorWidth).toBe(900)
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: -900 }))
  expect(settings.editorWidth).toBe(360)
})

it('answers to the arrow keys, and a double click brings the first width back', async () => {
  const settings = useSettingsStore()
  const wrapper = mountBox()
  await wrapper.find('.nl-resize').trigger('keydown', { key: 'ArrowLeft' })
  expect(settings.editorWidth).toBe(624)
  await wrapper.find('.nl-resize').trigger('keydown', { key: 'ArrowDown' })
  expect(settings.editorWidth).toBe(624)
  await wrapper.find('.nl-resize').trigger('dblclick')
  expect(settings.editorWidth).toBe(640)
})

it('has no handle for the height', () => {
  expect(mountBox().findAll('.nl-resize')).toHaveLength(1)
})
