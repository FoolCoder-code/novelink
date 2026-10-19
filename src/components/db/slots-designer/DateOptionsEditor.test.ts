import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import DateOptionsEditor from './DateOptionsEditor.vue'

function ruleset(id: string, name: string, origin: EffectiveRuleset['origin']): EffectiveRuleset {
  return { offsetHours: 0, yearHours: 0, id, name, origin, hoursPerDay: 24, minutesPerHour: 60, leap: 'none', months: [{ name: 'M1', days: 30 }] }
}

const rulesets = [
  ruleset('gregorian', '公曆 Gregorian', 'builtin'),
  ruleset('grp', '群組曆', 'group'),
  ruleset('own', '專案曆', 'project'),
]

beforeEach(() => {
  setActivePinia(createPinia())
  useCalendarStore().rulesets = rulesets
})

function make(options: Record<string, unknown> = {}, disabled = false) {
  return mount(DateOptionsEditor, { props: { options, disabled } as never })
}

function select(wrapper: ReturnType<typeof make>) {
  return wrapper.find('select')
}

describe('DateOptionsEditor', () => {
  it('lists every ruleset in the store with its origin tag', () => {
    const texts = make().findAll('option').map((option) => option.text())
    expect(texts).toEqual([
      '公曆 Gregorian · 內建 Built-in',
      '群組曆 · 群組 Group',
      '專案曆 · 專案 Project',
    ])
  })

  it('pre-selects the built-in Gregorian ruleset when none is stored', () => {
    expect((select(make()).element as HTMLSelectElement).value).toBe('gregorian')
  })

  it('shows the stored ruleset as selected', () => {
    expect((select(make({ rulesetId: 'own' })).element as HTMLSelectElement).value).toBe('own')
  })

  it('emits the chosen ruleset id', async () => {
    const wrapper = make({ rulesetId: 'gregorian' })
    await select(wrapper).setValue('grp')
    expect(wrapper.emitted('update:options')).toEqual([[{ rulesetId: 'grp' }]])
  })

  it('tags a stored ruleset that is no longer visible as missing', () => {
    const wrapper = make({ rulesetId: 'deleted' })
    const texts = wrapper.findAll('option').map((option) => option.text())
    expect(texts.at(-1)).toBe('曆法遺失 Calendar missing')
    expect((select(wrapper).element as HTMLSelectElement).value).toBe('deleted')
  })

  it('does not emit while disabled', async () => {
    const wrapper = make({ rulesetId: 'gregorian' }, true)
    expect(select(wrapper).attributes('disabled')).toBeDefined()
    await select(wrapper).trigger('change')
    expect(wrapper.emitted('update:options')).toBeUndefined()
  })

  it('reports a failed ruleset load through the toast store', async () => {
    useCalendarStore().rulesets = []
    vi.spyOn(useCalendarStore(), 'load').mockRejectedValue(new Error('offline'))
    make()
    await Promise.resolve()
    await Promise.resolve()
    expect(useToastStore().current?.kind).toBe('error')
  })
})
