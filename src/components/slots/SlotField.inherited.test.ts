import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SlotKind } from '@/api/world'
import type { Options, Value } from '@/db/slots'
import SlotField from './SlotField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

const sub = { id: 'text', name: '文字', kind: 'TEXT' as const, options: {} }

const cases: Record<'TEXT' | 'NUMBER' | 'LIST' | 'TABLE' | 'RELATION', { options: Options; modelValue: Value }> = {
  TEXT: { options: {}, modelValue: '林默' },
  NUMBER: { options: { integer: false, min: null, max: null, unit: null }, modelValue: 3 },
  LIST: { options: { itemFields: [sub] }, modelValue: [{ text: 'alpha' }] },
  TABLE: { options: { columns: [sub], defaultView: 'table' }, modelValue: [{ text: 'alpha' }] },
  RELATION: { options: { targetTypeId: 'faction', multiple: true }, modelValue: ['e1'] },
}

function mountKind(kind: keyof typeof cases, state: 'inherited' | 'overridden' | 'own') {
  const lookup = { names: { e1: '灰港商會' }, search: vi.fn(async () => []) }
  return mount(SlotField, {
    props: { label: '欄位', kind: kind as SlotKind, ...cases[kind], state, lookup },
  })
}

/** The element that carries the darkened inherited look: the input for text kinds, the box for boxed kinds. */
function darkened(wrapper: ReturnType<typeof mountKind>, kind: keyof typeof cases) {
  return kind === 'TEXT' || kind === 'NUMBER'
    ? wrapper.get('.nl-slot__field input')
    : wrapper.get('.nl-slot__field .nl-slot__box')
}

describe('SlotField inherited look', () => {
  it.each(Object.keys(cases) as (keyof typeof cases)[])('darkens %s while inherited and not overridden', (kind) => {
    const el = darkened(mountKind(kind, 'inherited'), kind)
    const marked = el.attributes('readonly') !== undefined || el.attributes('aria-disabled') === 'true'
    expect(marked).toBe(true)
  })

  it.each(Object.keys(cases) as (keyof typeof cases)[])('shows the normal look for %s once overridden', (kind) => {
    const wrapper = mountKind(kind, 'overridden')
    const el = darkened(wrapper, kind)
    expect(el.attributes('readonly')).toBeUndefined()
    expect(el.attributes('aria-disabled')).toBeUndefined()
    expect(wrapper.find('.nl-slot__field [inert]').exists()).toBe(false)
  })

  it.each(['LIST', 'TABLE', 'RELATION'] as const)('makes every inner control of %s inert while inherited', (kind) => {
    const wrapper = mountKind(kind, 'inherited')
    const controls = wrapper.findAll('.nl-slot__field button, .nl-slot__field input')
    expect(controls.length).toBeGreaterThan(0)
    for (const control of controls) {
      expect(control.element.closest('[inert]')).not.toBeNull()
    }
  })

  it.each(['TEXT', 'NUMBER', 'LIST', 'TABLE', 'RELATION'] as const)('emits override from the %s button', async (kind) => {
    const wrapper = mountKind(kind, 'inherited')
    await wrapper.get('.nl-slot__state button').trigger('click')
    expect(wrapper.emitted('override')).toHaveLength(1)
  })
})

describe('SlotField origin row', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/components/slots/SlotField.vue'), 'utf8')
  const rule = (selector: string) => {
    const start = sfc.indexOf(`\n${selector} {`)
    return start < 0 ? '' : sfc.slice(start, sfc.indexOf('}', start))
  }

  it('separates the 專案 tag from the title with the spacing token', () => {
    expect(rule('.nl-slot__head')).toMatch(/gap:\s*var\(--space-2\)/)
  })

  it('never clips the badge or the button, and shows the type text whole or not at all', () => {
    expect(rule('.nl-slot__head')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.nl-slot__state')).toMatch(/flex:\s*none/)
    expect(rule('.nl-slot__state')).not.toMatch(/overflow:\s*hidden/)
    expect(rule('.nl-slot__type')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.nl-slot__type')).toMatch(/overflow:\s*hidden/)
    expect(rule('.nl-slot__type::before')).toMatch(/content:\s*''/)
    expect(rule('.nl-slot__type::before')).toMatch(/height:\s*100%/)
  })

  it('keeps the origin row below the title with the button beside the badge', () => {
    expect(rule('.nl-slot__state')).toMatch(/display:\s*flex/)
    expect(rule('.nl-slot__state')).not.toMatch(/space-between/)
  })
})
