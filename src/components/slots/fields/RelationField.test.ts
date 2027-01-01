import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EntryRef, RelationLookup } from '../types'
import RelationField from './RelationField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

type Wrapper = VueWrapper<InstanceType<typeof RelationField>>
const mounted: Wrapper[] = []

const entries: EntryRef[] = [
  { id: 'e1', name: '灰港商會', typeId: 'faction' },
  { id: 'e2', name: '船工公會', typeId: 'faction' },
  { id: 'e3', name: '海關署', typeId: 'faction' },
]

function makeLookup(names: Record<string, string> = {}, found: EntryRef[] = entries): RelationLookup & {
  search: ReturnType<typeof vi.fn>
} {
  return { names, search: vi.fn(async () => found) }
}

function mountField(
  modelValue: string | string[] | null,
  options: { targetTypeId?: string | null; multiple?: boolean },
  flags: { lookup?: RelationLookup; disabled?: boolean; invalid?: boolean; ariaLabel?: string } = {},
): Wrapper {
  const wrapper = mount(RelationField, {
    attachTo: document.body,
    props: {
      modelValue,
      options: { targetTypeId: 'faction', multiple: false, ...options },
      inputId: 'faction-rel',
      ...flags,
    },
  })
  mounted.push(wrapper)
  return wrapper
}

function input(wrapper: Wrapper) {
  return wrapper.get('input#faction-rel')
}

function emitted(wrapper: Wrapper) {
  return wrapper.emitted('update:modelValue') ?? []
}

function options(wrapper: Wrapper) {
  return wrapper.findAll('[role="option"]')
}

async function type(wrapper: Wrapper, text: string) {
  await input(wrapper).setValue(text)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  vi.useRealTimers()
})

describe('RelationField', () => {
  it('shows the selected name in single mode with a clear button', async () => {
    const wrapper = mountField('e1', {}, { lookup: makeLookup({ e1: '灰港商會' }) })
    expect(wrapper.find('.nl-pill').text()).toBe('灰港商會')
    await wrapper.get('button').trigger('click')
    expect(emitted(wrapper)).toEqual([[null]])
  })

  it('renders selected names as removable pills in multiple mode', async () => {
    const wrapper = mountField(
      ['e2', 'e1'],
      { multiple: true },
      { lookup: makeLookup({ e1: '灰港商會', e2: '船工公會' }) },
    )
    expect(wrapper.findAll('.nl-pill').map((pill) => pill.text())).toEqual(['船工公會', '灰港商會'])
    await wrapper.get('button[aria-label="移除 Remove 灰港商會"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[['e2']]])
  })

  it('falls back to a missing label with the id in a title', () => {
    const wrapper = mountField(['ghost'], { multiple: true }, { lookup: makeLookup() })
    const pill = wrapper.get('.nl-pill')
    expect(pill.text()).toBe('（找不到條目） (Entry not found)')
    expect(pill.attributes('title')).toBe('ghost')
  })

  it('shows names learned from search before lookup.names updates', async () => {
    const lookup = makeLookup({})
    const wrapper = mountField(null, {}, { lookup })
    await input(wrapper).trigger('click')
    await flushPromises()
    await options(wrapper)[0].trigger('click')
    const value = emitted(wrapper)[0][0]
    await wrapper.setProps({ modelValue: value as string })
    expect(wrapper.get('.nl-pill').text()).toBe('灰港商會')
  })

  it('is read-only and shows ids without a lookup', async () => {
    const wrapper = mountField(['e1'], { multiple: true })
    expect(input(wrapper).attributes('readonly')).toBeDefined()
    expect(wrapper.get('.nl-pill').text()).toBe('e1')
    expect(wrapper.find('button').exists()).toBe(false)
    await input(wrapper).trigger('click')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('searches every type with a null target and marks each result type', async () => {
    const typeOf = vi.fn(() => ({ name: '勢力', shape: 'hexagon', color: 'entity-faction' }))
    const lookup = { ...makeLookup(), typeOf }
    const wrapper = mountField(null, { targetTypeId: null }, { lookup })
    expect(input(wrapper).attributes('readonly')).toBeUndefined()
    await type(wrapper, 'a')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(lookup.search).toHaveBeenCalledWith('a', null)
    expect(wrapper.get('[role="option"] [role="img"]').attributes('aria-label')).toBe('勢力')
  })

  it('marks selected entries with their type when the target is null', () => {
    const typeOf = () => ({ name: '勢力', shape: 'hexagon', color: 'entity-faction' })
    const lookup = { ...makeLookup({ e1: '灰港商會' }), typeOf }
    const wrapper = mountField(['e1'], { targetTypeId: null, multiple: true }, { lookup })
    expect(wrapper.get('.nl-pill [role="img"]').attributes('aria-label')).toBe('勢力')
  })

  it('leaves its owner out of any-type results only', async () => {
    const found = [{ id: 'self', name: '自己', typeId: 'event' }, ...entries]
    const anyType = { ...makeLookup({}, found), ownerId: 'self' }
    const wrapper = mountField(null, { targetTypeId: null }, { lookup: anyType })
    await input(wrapper).trigger('click')
    await flushPromises()
    expect(options(wrapper).map((option) => option.text())).toEqual(['灰港商會', '船工公會', '海關署'])

    const typed = { ...makeLookup({}, found), ownerId: 'self' }
    const typedWrapper = mountField(null, { targetTypeId: 'faction' }, { lookup: typed })
    await input(typedWrapper).trigger('click')
    await flushPromises()
    expect(options(typedWrapper).map((option) => option.text())).toContain('自己')
  })

  it('debounces typing by about 200ms before searching', async () => {
    const lookup = makeLookup()
    const wrapper = mountField(null, {}, { lookup })
    await type(wrapper, 'a')
    await type(wrapper, 'ab')
    vi.advanceTimersByTime(199)
    expect(lookup.search).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await flushPromises()
    expect(lookup.search).toHaveBeenCalledTimes(1)
    expect(lookup.search).toHaveBeenCalledWith('ab', 'faction')
    expect(options(wrapper).map((option) => option.text())).toEqual(['灰港商會', '船工公會', '海關署'])
  })

  it('opens the list above the field when the foot of the window leaves it no room', async () => {
    window.innerHeight = 600
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    wrapper.element.getBoundingClientRect = () => ({ left: 100, top: 540, right: 400, bottom: 568 }) as DOMRect
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120)
    await input(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="listbox"]').classes()).toContain('nl-relation__list--above')
    height.mockRestore()
  })

  it('opens the list below the field when there is room', async () => {
    window.innerHeight = 600
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    wrapper.element.getBoundingClientRect = () => ({ left: 100, top: 100, right: 400, bottom: 128 }) as DOMRect
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120)
    await input(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="listbox"]').classes()).not.toContain('nl-relation__list--above')
    height.mockRestore()
  })

  it('lists a first page immediately on click with an empty query', async () => {
    const lookup = makeLookup()
    const wrapper = mountField(null, {}, { lookup })
    await input(wrapper).trigger('click')
    await flushPromises()
    expect(lookup.search).toHaveBeenCalledWith('', 'faction')
    expect(input(wrapper).attributes('aria-expanded')).toBe('true')
    expect(input(wrapper).attributes('aria-controls')).toBe('faction-rel-listbox')
  })

  it('ignores stale search results', async () => {
    const pending: Array<(value: EntryRef[]) => void> = []
    const lookup: RelationLookup & { search: ReturnType<typeof vi.fn> } = {
      names: {},
      search: vi.fn(() => new Promise<EntryRef[]>((resolve) => pending.push(resolve))),
    }
    const wrapper = mountField(null, {}, { lookup })
    await type(wrapper, 'a')
    vi.advanceTimersByTime(200)
    await type(wrapper, 'ab')
    vi.advanceTimersByTime(200)
    expect(lookup.search).toHaveBeenCalledTimes(2)

    pending[1]([entries[1]])
    await flushPromises()
    pending[0]([entries[0]])
    await flushPromises()
    expect(options(wrapper).map((option) => option.text())).toEqual(['船工公會'])
  })

  it('moves the active option with arrow keys and selects with Enter in single mode', async () => {
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    await input(wrapper).trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()
    await input(wrapper).trigger('keydown', { key: 'ArrowDown' })
    expect(options(wrapper)[1].attributes('aria-selected')).toBe('true')
    await input(wrapper).trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toEqual([['e2']])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('appends a picked id in multiple mode and hides already selected entries', async () => {
    const wrapper = mountField(['e1'], { multiple: true }, { lookup: makeLookup({ e1: '灰港商會' }) })
    await input(wrapper).trigger('click')
    await flushPromises()
    expect(options(wrapper).map((option) => option.text())).toEqual(['船工公會', '海關署'])
    await options(wrapper)[0].trigger('click')
    expect(emitted(wrapper)).toEqual([[['e1', 'e2']]])
  })

  it('closes on Escape and on outside pointer down', async () => {
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    await input(wrapper).trigger('click')
    await flushPromises()
    await input(wrapper).trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)

    await input(wrapper).trigger('click')
    await flushPromises()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('does not select while composing', async () => {
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    await input(wrapper).trigger('click')
    await flushPromises()
    await input(wrapper).trigger('keydown', { key: 'Enter', isComposing: true })
    expect(emitted(wrapper)).toHaveLength(0)
  })

  it('wires combobox attributes to the input id', () => {
    const wrapper = mountField(null, {}, { lookup: makeLookup() })
    const field = input(wrapper)
    expect(field.attributes('role')).toBe('combobox')
    expect(field.attributes('aria-autocomplete')).toBe('list')
    expect(field.attributes('aria-expanded')).toBe('false')
  })

  it('hides remove and clear controls and blocks search when disabled', async () => {
    const lookup = makeLookup({ e1: '灰港商會' })
    const wrapper = mountField('e1', {}, { lookup, disabled: true })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(input(wrapper).attributes('readonly')).toBeDefined()
    await input(wrapper).trigger('click')
    expect(lookup.search).not.toHaveBeenCalled()
  })

  it('marks the input invalid', () => {
    const wrapper = mountField(null, {}, { lookup: makeLookup(), invalid: true })
    expect(input(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel to the input and the listbox only when provided', async () => {
    const named = mountField(null, {}, { lookup: makeLookup(), ariaLabel: '陣營 Camp' })
    expect(input(named).attributes('aria-label')).toBe('陣營 Camp')
    await input(named).trigger('click')
    await flushPromises()
    expect(named.get('[role="listbox"]').attributes('aria-label')).toBe('陣營 Camp')

    const plain = mountField(null, {}, { lookup: makeLookup() })
    expect(input(plain).attributes('aria-label')).toBeUndefined()
  })
  it('opens a selected target from its pill when the lookup can open entries', async () => {
    const open = vi.fn()
    const wrapper = mountField(['e1', 'e2'], { multiple: true }, { lookup: { ...makeLookup({ e1: '灰港商會', e2: '船工公會' }), open } })
    const links = wrapper.findAll('.nl-relation__open')
    expect(links.map((link) => link.text())).toEqual(['灰港商會', '船工公會'])
    await links[1].trigger('click')
    expect(open).toHaveBeenCalledWith('e2')
  })

  it('shows no open control without an open handler, for a missing entry, or on a disabled field', () => {
    expect(mountField(['e1'], { multiple: true }, { lookup: makeLookup({ e1: '灰港商會' }) }).find('.nl-relation__open').exists()).toBe(false)
    const open = vi.fn()
    const lookup = { ...makeLookup({ e1: '灰港商會' }), open }
    expect(mountField(['ghost'], { multiple: true }, { lookup }).find('.nl-relation__open').exists()).toBe(false)
    expect(mountField(['e1'], { multiple: true }, { lookup, disabled: true }).find('.nl-relation__open').exists()).toBe(false)
  })
})
