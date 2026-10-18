import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SlotKind } from '@/api/world'
import { SLOT_KIND_LABELS } from '@/db/slots'
import SlotField from './SlotField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

vi.mock('./index', async () => {
  const { defineComponent, h } = await import('vue')
  const TestInput = defineComponent({
    props: ['modelValue', 'options', 'inputId', 'disabled', 'invalid', 'lookup'],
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

describe('SlotField', () => {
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

  it('shows no state markers or buttons for own or undefined state', () => {
    const wrapper = mountSlot({ state: 'own' })
    expect(wrapper.find('.nl-slot__state').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('input').attributes('disabled')).toBeUndefined()
    expect(mountSlot().find('.nl-slot__state').exists()).toBe(false)
  })

  it('disables the field and offers Override when inherited', async () => {
    const wrapper = mountSlot({ state: 'inherited', groupName: '灰港群組' })
    expect(wrapper.find('.ob--group .ob__text').text()).toBe('灰港群組')
    expect(wrapper.find('.ob--group .ob__arrow').exists()).toBe(true)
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
    expect(wrapper.find('.nl-slot__mark').text()).toBe('● 已覆寫 Overridden')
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
    expect(wrapper.find('.ob--project .ob__text').text()).toBe('專案 Project')
    expect(wrapper.find('.nl-slot__state').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
    expect(wrapper.find('input').attributes('disabled')).toBeUndefined()
  })

  it('tags an overridden definition 欄位已覆寫 Slot overridden next to a project tag and not for others', () => {
    expect(mountSlot({ state: 'inherited', groupName: '群組', slotOverridden: true }).find('.nl-tag').text()).toBe('欄位已覆寫 Slot overridden')
    expect(mountSlot({ project: true, slotOverridden: true }).findAll('.nl-tag').map((t) => t.text())).toEqual(['欄位已覆寫 Slot overridden'])
    expect(mountSlot({ project: true, slotOverridden: true }).find('.ob--project').exists()).toBe(true)
    expect(mountSlot({ state: 'inherited', groupName: '群組' }).find('.nl-tag').exists()).toBe(false)
  })

  it('shows no project tag for a group or own field', () => {
    expect(mountSlot({ state: 'inherited', groupName: '群組' }).find('.nl-tag').exists()).toBe(false)
    expect(mountSlot({ state: 'inherited', groupName: '群組' }).find('.ob--project').exists()).toBe(false)
    expect(mountSlot({ state: 'own' }).find('.nl-tag').exists()).toBe(false)
  })
})
