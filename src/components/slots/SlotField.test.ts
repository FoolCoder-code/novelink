import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SlotKind } from '@/api/world'
import { SLOT_KIND_LABELS } from '@/db/slots'
import SlotField from './SlotField.vue'
import { useSessionStore } from '@/stores/session'
import type { SessionInfo } from '@/api/session'

beforeEach(() => {
  setActivePinia(createPinia())
})

vi.mock('./index', async () => {
  const { defineComponent, h } = await import('vue')
  const TestInput = defineComponent({
    name: 'TestInput',
    props: ['modelValue', 'options', 'inputId', 'disabled', 'invalid', 'lookup', 'fieldName', 'required', 'locked'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          id: props.inputId,
          value: typeof props.modelValue === 'string' ? props.modelValue : '',
          disabled: props.disabled,
          'aria-invalid': props.invalid ? 'true' : undefined,
          onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
        })
    },
  })
  return { FIELD_COMPONENTS: new Proxy({}, { get: () => TestInput }) }
})

function mountSlot(props: Partial<InstanceType<typeof SlotField>['$props']> = {}) {
  return mount(SlotField, {
    props: { label: '全名 Full name', kind: 'TEXT', options: {}, modelValue: '林默', ...props },
  })
}

function setScope(kind: 'group' | 'project') {
  useSessionStore().info = { kind } as SessionInfo
}

describe('SlotField', () => {
  beforeEach(() => setScope('project'))

  it('points the label at the control', () => {
    const wrapper = mountSlot()
    const control = wrapper.find('input')
    expect(wrapper.find('label').text()).toBe('全名 Full name')
    expect(wrapper.find('label').attributes('for')).toBe(control.attributes('id'))
    expect(control.element.value).toBe('林默')
  })

  it.each(Object.keys(SLOT_KIND_LABELS) as SlotKind[])('shows the badge for %s', (kind) => {
    const wrapper = mountSlot({ kind })
    expect(wrapper.find('.nl-slot__type').text()).toBe(SLOT_KIND_LABELS[kind])
  })

  it('appends the target type name to a RELATION badge', () => {
    const wrapper = mountSlot({ kind: 'RELATION', relationTargetName: '勢力' })
    expect(wrapper.find('.nl-slot__type').text()).toBe('RELATION → 勢力')
  })

  it('marks required with an aria-hidden asterisk', () => {
    const marker = mountSlot({ required: true }).find('.nl-slot__req')
    expect(marker.text()).toBe('*')
    expect(marker.attributes('aria-hidden')).toBe('true')
  })

  it('puts the origin indicator in the label row, between the label and the type', () => {
    const wrapper = mountSlot({ state: 'inherited', groupName: '灰港群組' })
    const head = wrapper.find('.nl-slot__head')
    const row = head.find('.nl-slot__state')
    expect(row.find('.ob').exists()).toBe(true)
    expect(row.element.nextElementSibling).toBe(head.find('.nl-slot__type').element)
  })

  it('keeps the override or revert button right beside the indicator', () => {
    const inherited = mountSlot({ state: 'inherited', groupName: '灰港群組' }).find('.nl-slot__state')
    expect(inherited.element.children[0].classList).toContain('ob')
    expect(inherited.element.children[1].tagName).toBe('BUTTON')
    const overridden = mountSlot({ state: 'overridden' }).find('.nl-slot__state')
    expect(overridden.element.children[0].classList).toContain('ob')
    expect(overridden.element.children[1].tagName).toBe('BUTTON')
  })

  it('offers no button for own fields', () => {
    expect(mountSlot({ state: 'own' }).findAll('button')).toHaveLength(0)
    expect(mountSlot().findAll('button')).toHaveLength(0)
  })

  it('disables the field and offers Override when inherited', async () => {
    const wrapper = mountSlot({ state: 'inherited', groupName: '灰港群組' })
    expect(wrapper.find('.ob--group .ob__text').text()).toBe('灰港群組')
    expect(wrapper.find('.ob--group .ob__icon').classes()).toContain('lucide-arrow-down-to-line')
    expect(wrapper.find('input').element.disabled).toBe(true)
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('button').text()).toBe('覆寫 Override')
    expect(wrapper.emitted('override')).toHaveLength(1)
  })

  it('falls back to 群組 when inherited without a group name', () => {
    const wrapper = mountSlot({ state: 'inherited' })
    expect(wrapper.find('.ob--group .ob__text').text()).toBe('群組 Group')
  })

  it('makes the field editable and offers Revert when overridden', async () => {
    const wrapper = mountSlot({ state: 'overridden' })
    expect(wrapper.find('.ob--overridden .ob__text').text()).toBe('已覆寫 Overridden')
    expect(wrapper.find('input').element.disabled).toBe(false)
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('button').text()).toBe('還原 Revert')
    expect(wrapper.emitted('revert')).toHaveLength(1)
  })

  it('marks the control invalid and highlights the field without rendering the error text', async () => {
    const wrapper = mountSlot({ error: '此欄位為必填 Required' })
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('input').attributes('aria-describedby')).toBeUndefined()
    expect(wrapper.find('.nl-slot__field--invalid').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('此欄位為必填')

    await wrapper.setProps({ error: null })
    expect(wrapper.find('input').attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.find('.nl-slot__field--invalid').exists()).toBe(false)
  })

  it('forwards field updates', async () => {
    const wrapper = mountSlot()
    await wrapper.find('input').setValue('船夫')
    expect(wrapper.emitted('update:modelValue')).toEqual([['船夫']])
  })

  it('tags a project field 專案 and offers no override or revert', () => {
    const wrapper = mountSlot({ project: true, state: 'own' })
    expect(wrapper.find('.ob--project.ob--current .ob__text').text()).toBe('專案 Project')
    expect(wrapper.findAll('button')).toHaveLength(0)
    expect(wrapper.find('input').attributes('disabled')).toBeUndefined()
  })

  it('shows the project view badges in accent for own and project fields and gray for group fields', () => {
    expect(mountSlot({ state: 'own' }).find('.ob--project.ob--current').exists()).toBe(true)
    expect(mountSlot({ state: 'inherited', groupName: '群組' }).find('.ob--group.ob--current').exists()).toBe(false)
    expect(mountSlot({ state: 'inherited', groupName: '群組' }).find('.ob--group').exists()).toBe(true)
  })

  it('shows the group view badge in accent for the group own field', () => {
    setScope('group')
    const wrapper = mountSlot({ state: 'own' })
    expect(wrapper.find('.ob--group.ob--current .ob__text').text()).toBe('群組 Group')
    expect(wrapper.find('.ob--project').exists()).toBe(false)
  })

  it('tags an overridden definition 欄位已覆寫 Slot overridden as an overridden badge', () => {
    const wrapper = mountSlot({ project: true, slotOverridden: true })
    expect(wrapper.find('.ob--overridden .ob__text').text()).toBe('欄位已覆寫 Slot overridden')
    expect(wrapper.find('.ob--project').exists()).toBe(false)
    expect(wrapper.find('.nl-tag').exists()).toBe(false)
  })
})

describe('SlotField time slot', () => {
  it('shows the timeline origin for the time field, even on a project view', () => {
    setScope('project')
    const wrapper = mountSlot({ timeline: true, state: 'inherited', groupName: '群組' })
    expect(wrapper.find('.ob--timeline').text()).toBe('時間軸 Timeline')
    expect(wrapper.find('.ob--group').exists()).toBe(false)
  })

  it('gives a date field its name and drops the label, which would point at nothing', () => {
    const wrapper = mountSlot({ kind: 'DATE', label: '出生 Born', required: true })
    expect(wrapper.find('label').exists()).toBe(false)
    const field = wrapper.findComponent({ name: 'TestInput' })
    expect(field.props('fieldName')).toBe('出生 Born')
    expect(field.props('required')).toBe(true)
  })

  it('lets an own event change its time here, and locks the time of a group event to the timeline', () => {
    const locked = (state: 'own' | 'inherited' | 'overridden') =>
      mountSlot({ kind: 'DATE_RANGE', timeline: true, state }).findComponent({ name: 'TestInput' }).props('locked')
    expect(locked('own')).toBe(false)
    expect(locked('inherited')).toBe(true)
    expect(locked('overridden')).toBe(true)
    expect(mountSlot({ kind: 'DATE_RANGE' }).findComponent({ name: 'TestInput' }).props('locked')).toBeFalsy()
  })
})
