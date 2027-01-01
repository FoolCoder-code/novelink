import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting } from '@/api/registry'
import type { SlotPreset } from '@/stores/slotPresets'
import SlotPresetMenu from './SlotPresetMenu.vue'

vi.mock('@/api/registry')

const presets: SlotPreset[] = [
  { id: 'pr1', name: '陣營', kind: 'SELECT', options: ['正派', '反派'] },
  { id: 'pr2', name: '年齡', kind: 'NUMBER' },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
})

async function mountMenu(list: SlotPreset[] | null) {
  if (list) vi.mocked(getSetting).mockResolvedValue(JSON.stringify(list))
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(SlotPresetMenu, { global: { plugins: [pinia] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

const trigger = (w: Awaited<ReturnType<typeof mountMenu>>) => w.get('button[aria-haspopup="menu"]')
// The menu opens on the body, outside the component.
const page = new DOMWrapper(document.body)

describe('SlotPresetMenu', () => {
  it('is disabled and links its note when there are no presets', async () => {
    const w = await mountMenu(null)
    expect(trigger(w).attributes('disabled')).toBeDefined()
    expect(trigger(w).attributes('aria-describedby')).toBe(w.get('.sdm__help').attributes('id'))
    expect(w.get('.sdm__help').text()).toContain('全域設定')
  })

  it('opens a menu of presets with their kinds', async () => {
    const w = await mountMenu(presets)
    expect(trigger(w).attributes('disabled')).toBeUndefined()
    expect(trigger(w).attributes('aria-expanded')).toBe('false')
    await trigger(w).trigger('click')
    expect(trigger(w).attributes('aria-expanded')).toBe('true')
    expect(page.findAll('[role="menuitem"]').map((item) => item.text())).toEqual(['陣營SELECT', '年齡NUMBER'])
    w.unmount()
  })

  it('opens the menu on the body above every layer and focuses its first preset', async () => {
    const w = await mountMenu(presets)
    await trigger(w).trigger('click')
    await flushPromises()
    expect(page.get('[role="menu"]').element.parentElement).toBe(document.body)
    expect(document.activeElement).toBe(page.findAll('[role="menuitem"]')[0]!.element)
    w.unmount()
  })

  it('emits the chosen preset and closes', async () => {
    const w = await mountMenu(presets)
    await trigger(w).trigger('click')
    await page.findAll('[role="menuitem"]')[1]!.trigger('click')
    expect(w.emitted('pick')).toEqual([[presets[1]]])
    expect(page.find('[role="menu"]').exists()).toBe(false)
    w.unmount()
  })

  it('closes on Escape and moves focus back to the trigger', async () => {
    const w = await mountMenu(presets)
    await trigger(w).trigger('click')
    await page.find('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger(w).element)
    w.unmount()
  })

  it('moves between items with the arrow keys and wraps', async () => {
    const w = await mountMenu(presets)
    await trigger(w).trigger('click')
    const items = page.findAll('[role="menuitem"]')
    await items[0]!.trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[1]!.element)
    await items[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0]!.element)
    w.unmount()
  })

  it('closes when the pointer lands outside the menu', async () => {
    const w = await mountMenu(presets)
    await trigger(w).trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(page.find('[role="menu"]').exists()).toBe(false)
    w.unmount()
  })
})
