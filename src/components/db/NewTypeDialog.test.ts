import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createType, type EntryType, type EffectiveType } from '@/api/world'
import { ENTITY_COLOR_TOKENS } from '@/db/entityVisual'
import { useDbStore } from '@/stores/db'
import { useToastStore } from '@/stores/toast'
import NewTypeDialog from './NewTypeDialog.vue'

/** The dialog is teleported to the body, outside the wrapper. */
const page = new DOMWrapper(document.body)

vi.mock('@/api/world')

const mounted: VueWrapper[] = []
let pinia: Pinia

function setup(open = true) {
  const wrapper = mount(NewTypeDialog, { props: { open }, attachTo: document.body, global: { plugins: [pinia] } })
  mounted.push(wrapper)
  return wrapper
}

function existing(name: string): EffectiveType {
  return { entryType: { id: name, name, color: 'entity-item', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' }
}

const createdType: EntryType = { id: 't9', name: '勇者', color: 'entity-event', shape: 'diamond', sort: 0, systemKey: null, undeletable: false }
const primaryButton = () => document.querySelector<HTMLButtonElement>('.nl-btn--primary')!

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  vi.mocked(createType).mockReset()
})

const nameInput = () => document.getElementById('nt-name') as HTMLInputElement
const buttonWith = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement
const shapeOptions = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-labelledby="nt-shape-label"] [role="radio"]')]
const colorOptions = () => [...document.querySelectorAll<HTMLElement>('[aria-labelledby="nt-color-label"] [role="radio"]')]
const preview = () => document.querySelector('.nl-newtype__preview-row')!
const checked = (buttons: HTMLElement[]) => buttons.find((b) => b.getAttribute('aria-checked') === 'true')

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

describe('NewTypeDialog shell', () => {
  it('renders nothing when closed', () => {
    setup(false)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('renders a modal dialog named by its heading', () => {
    setup()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelId = dialog.getAttribute('aria-labelledby')!
    expect(document.getElementById(labelId)?.textContent).toContain('新增類型 New type')
  })

  it('focuses the name field on open', async () => {
    setup(false)
    await mounted[0].setProps({ open: true })
    await flushPromises()
    expect(document.activeElement).toBe(nameInput())
  })

  it('emits close on Escape, Cancel and backdrop click', async () => {
    const wrapper = setup()
    await page.find('.nl-newtype').trigger('keydown', { key: 'Escape' })
    await buttonWith('取消').click()
    await page.find('.nl-newtype-scrim').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(3)
  })

  it('does not emit close when the click lands inside the dialog', async () => {
    const wrapper = setup()
    await page.find('.nl-newtype').trigger('click')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('returns focus to the previously focused element on close', async () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const wrapper = setup(false)
    await wrapper.setProps({ open: true })
    await flushPromises()
    await wrapper.setProps({ open: false })
    await flushPromises()
    expect(document.activeElement).toBe(opener)
  })

  it('resets the form every time it opens', async () => {
    const wrapper = setup()
    nameInput().value = '勇者'
    nameInput().dispatchEvent(new Event('input'))
    await flushPromises()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(nameInput().value).toBe('')
  })
})

describe('NewTypeDialog pickers', () => {
  it('starts with circle shape and the first color token checked', () => {
    setup()
    expect(checked(shapeOptions())?.textContent).toContain('Circle')
    expect(checked(colorOptions())?.textContent).toContain('角色色')
  })

  it('selects a shape on click and updates the preview glyph', async () => {
    setup()
    shapeOptions()[1].click()
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Diamond')
    expect(preview().querySelector('polygon')).not.toBeNull()
    expect(preview().querySelector('circle')).toBeNull()
  })

  it('moves the shape selection with arrow keys and keeps roving tabindex', async () => {
    setup()
    shapeOptions()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Diamond')
    expect(document.activeElement).toBe(shapeOptions()[1])
    expect(shapeOptions().map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1, -1])
    shapeOptions()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    shapeOptions()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Rounded square')
  })

  it('selects a color on click and moves with arrow keys', async () => {
    setup()
    colorOptions()[4].click()
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('事件色')
    colorOptions()[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('自訂 Custom')
    expect(document.activeElement).toBe(colorOptions()[5])
    colorOptions()[5].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('角色色')
    expect(document.activeElement).toBe(colorOptions()[0])
    expect(colorOptions().map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
  })

  it('renders one labelled swatch per palette token, then the custom radio, in order', () => {
    setup()
    const labels = colorOptions().map((b) => b.textContent?.trim())
    expect(labels).toEqual([
      '角色色 Character color',
      '地點色 Location color',
      '物品色 Item color',
      '勢力色 Faction color',
      '事件色 Event color',
      '自訂 Custom',
    ])
    expect(labels).toHaveLength(ENTITY_COLOR_TOKENS.length + 1)
  })

  it('updates the preview text as the name is typed', async () => {
    setup()
    nameInput().value = '  魔王  '
    nameInput().dispatchEvent(new Event('input'))
    await flushPromises()
    expect(preview().textContent).toContain('魔王')
  })

  it('resets shape and color on reopen', async () => {
    const wrapper = setup()
    shapeOptions()[2].click()
    colorOptions()[3].click()
    await flushPromises()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(checked(shapeOptions())?.textContent).toContain('Circle')
    expect(checked(colorOptions())?.textContent).toContain('角色色')
  })
})

describe('NewTypeDialog custom color', () => {
  const picker = () => document.querySelector<HTMLInputElement>('.nl-newtype__picker')!
  const previewStyle = () => preview().querySelector('svg')!.getAttribute('style') ?? ''

  it('renders one color control, inside the custom chip', () => {
    setup()
    const controls = document.querySelectorAll('[aria-labelledby="nt-color-label"] input')
    expect(controls).toHaveLength(1)
    expect(colorOptions()[5].contains(picker())).toBe(true)
    expect(document.querySelector('[aria-labelledby="nt-color-label"]')!.children).toHaveLength(ENTITY_COLOR_TOKENS.length + 1)
  })

  it('labels the color input bilingually and keeps it in the tab order', () => {
    setup()
    expect(picker().type).toBe('color')
    expect(picker().getAttribute('aria-label')).toBe('自訂顏色 Custom color')
    expect(picker().tabIndex).toBe(0)
    expect(colorOptions()[5].getAttribute('role')).toBe('radio')
  })

  it('wraps the whole custom chip in a label around the color input', () => {
    setup()
    expect(colorOptions()[5].tagName).toBe('LABEL')
    expect(colorOptions()[5].querySelector('.nl-newtype__picker')).toBe(picker())
  })

  it('opens the color input when the chip text is clicked', () => {
    setup()
    const opened = vi.fn()
    picker().addEventListener('click', opened)
    colorOptions()[5].querySelector('.nl-newtype__text')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('keeps the color input focusable on its own', () => {
    setup()
    picker().focus()
    expect(document.activeElement).toBe(picker())
  })

  it('shows the default grey dot until a color is picked', async () => {
    setup()
    const dotFill = () => colorOptions()[5].querySelector('svg')!.getAttribute('style') ?? ''
    expect(dotFill()).toContain('rgb(128, 128, 128)')
    picker().value = '#3a6ea5'
    picker().dispatchEvent(new Event('input'))
    await flushPromises()
    expect(dotFill()).toContain('rgb(58, 110, 165)')
  })

  it('selects custom with Enter or Space without opening the picker', async () => {
    setup()
    const chip = colorOptions()[5]
    chip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flushPromises()
    expect(checked(colorOptions())).toBe(chip)
    colorOptions()[0].click()
    chip.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await flushPromises()
    expect(checked(colorOptions())).toBe(chip)
  })

  it('does not hijack Space pressed on the color input itself', async () => {
    setup()
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    picker().dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it('selects custom and previews the picked hex as the fill', async () => {
    setup()
    colorOptions()[5].click()
    picker().value = '#3a6ea5'
    picker().dispatchEvent(new Event('input'))
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('自訂 Custom')
    expect(previewStyle()).toContain('rgb(58, 110, 165)')
    expect(previewStyle()).not.toContain('stroke')
  })

  it('creates the type with the custom hex', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    setup()
    vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('勇者')
    colorOptions()[5].click()
    picker().value = '#3a6ea5'
    picker().dispatchEvent(new Event('input'))
    await flushPromises()
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(createType).toHaveBeenCalledWith('勇者', '#3a6ea5', 'circle')
  })

  it('stores an uppercase custom hex in lowercase', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    setup()
    vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('勇者')
    colorOptions()[5].click()
    picker().value = '#3A6EA5'
    picker().dispatchEvent(new Event('input'))
    await flushPromises()
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(createType).toHaveBeenCalledWith('勇者', '#3a6ea5', 'circle')
  })

  it('moves back to a palette token without losing the picked hex', async () => {
    setup()
    picker().value = '#3a6ea5'
    picker().dispatchEvent(new Event('input'))
    colorOptions()[1].click()
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('地點色')
    expect(previewStyle()).toContain('var(--entity-location)')
  })

  it('resets to the first palette token on reopen', async () => {
    const wrapper = setup()
    colorOptions()[5].click()
    await flushPromises()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(checked(colorOptions())?.textContent).toContain('角色色')
  })
})

async function typeName(value: string) {
  nameInput().value = value
  nameInput().dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('NewTypeDialog validation', () => {
  it('keeps the primary button enabled while the form is empty', () => {
    setup()
    expect(primaryButton().disabled).toBe(false)
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('pushes the empty-name toast, marks and focuses the field, and does not submit', async () => {
    setup()
    primaryButton().click()
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '請輸入名稱 Enter a name', kind: 'error' })
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(nameInput().closest('.nl-field')?.classList).toContain('nl-field--error')
    expect(document.activeElement).toBe(nameInput())
    expect(createType).not.toHaveBeenCalled()
  })

  it('pushes the duplicate-name toast for a name that matches an existing type case-insensitively', async () => {
    setup()
    useDbStore().types.push(existing('Hero'))
    await typeName('  hero ')
    primaryButton().click()
    await flushPromises()
    expect(useToastStore().current?.text).toBe('已有同名類型 A type with this name exists')
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(createType).not.toHaveBeenCalled()
  })

  it('clears the invalid state once the name is fixed', async () => {
    setup()
    primaryButton().click()
    await flushPromises()
    await typeName('勇者')
    expect(nameInput().getAttribute('aria-invalid')).toBeNull()
    expect(nameInput().closest('.nl-field')?.classList).not.toContain('nl-field--error')
  })

  it('has exactly one primary button', () => {
    setup()
    expect(document.querySelectorAll('.nl-btn--primary')).toHaveLength(1)
    expect(primaryButton().textContent).toContain('建立類型 Create')
  })
})

describe('NewTypeDialog submit', () => {
  it('creates the type with the trimmed name, color and shape, then refreshes and emits created', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = setup()
    const refresh = vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('  勇者  ')
    document.querySelectorAll<HTMLButtonElement>('[aria-labelledby="nt-shape-label"] [role="radio"]')[1].click()
    document.querySelectorAll<HTMLButtonElement>('[aria-labelledby="nt-color-label"] [role="radio"]')[4].click()
    await flushPromises()
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(createType).toHaveBeenCalledWith('勇者', 'entity-event', 'diamond')
    expect(refresh).toHaveBeenCalledOnce()
    expect(wrapper.emitted('created')).toEqual([['t9']])
  })

  it.each(ENTITY_COLOR_TOKENS.map((token, i) => [token, i] as const))(
    'passes the selected palette token %s to createType',
    async (token, index) => {
      vi.mocked(createType).mockResolvedValue(createdType)
      setup()
      vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
      await typeName('勇者')
      colorOptions()[index].click()
      await flushPromises()
      await page.find('form').trigger('submit')
      await flushPromises()
      expect(createType).toHaveBeenCalledWith('勇者', token, 'circle')
    },
  )

  it('still emits created when the list refresh fails', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = setup()
    vi.spyOn(useDbStore(), 'refresh').mockRejectedValue(new Error('boom'))
    await typeName('勇者')
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('created')).toEqual([['t9']])
  })

  it('pushes the IPC error message as a toast and keeps the form intact on failure', async () => {
    vi.mocked(createType).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    const wrapper = setup()
    await typeName('勇者')
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(wrapper.emitted('created')).toBeUndefined()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(nameInput().value).toBe('勇者')
  })

  it('pushes the create-failed toast for non-IPC errors', async () => {
    vi.mocked(createType).mockRejectedValue(new Error('net'))
    const wrapper = setup()
    await typeName('勇者')
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('建立失敗 Create failed')
    expect(wrapper.emitted('created')).toBeUndefined()
  })

  it('disables submit while the create is pending', async () => {
    vi.mocked(createType).mockReturnValue(new Promise<EntryType>(() => {}))
    setup()
    await typeName('勇者')
    await page.find('form').trigger('submit')
    await flushPromises()
    expect(primaryButton().disabled).toBe(true)
    await page.find('form').trigger('submit')
    expect(createType).toHaveBeenCalledOnce()
  })
})
