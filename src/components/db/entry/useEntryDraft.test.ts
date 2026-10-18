import { describe, expect, it } from 'vitest'
import type { EffectiveValue, Slot } from '@/api/world'
import { requiredMessage, useEntryDraft } from './useEntryDraft'

function slot(id: string, name: string, kind: Slot['kind'], extra: Partial<Slot> = {}, sort = 0): Slot {
  return {
    id,
    typeId: 't1',
    name,
    kind,
    required: false,
    showInList: true,
    optionsJson: null,
    sort,
    systemKey: null,
    system: false,
    ...extra,
  }
}

const slots: Slot[] = [
  slot('name', '全名', 'TEXT', {}, 0),
  slot('age', '年齡', 'NUMBER', {}, 1),
  slot('note', '備註', 'LONG_TEXT', {}, 2),
]

function val(slotId: string, valueJson: string, source: EffectiveValue['source'] = 'own'): EffectiveValue {
  return { slotId, valueJson, source }
}

function own(values: EffectiveValue[] = [val('name', '"林默"'), val('age', '27')]) {
  const draft = useEntryDraft(slots)
  draft.reset({ source: 'own', values })
  return draft
}

function group(values: EffectiveValue[]) {
  const draft = useEntryDraft(slots)
  draft.reset({ source: 'group', values })
  return draft
}

function valueOf(draft: ReturnType<typeof useEntryDraft>, id: string) {
  return draft.fieldList.value.find((f) => f.slot.id === id)
}

describe('useEntryDraft own entry', () => {
  it('loads fields in slot order with own mode and parsed values', () => {
    const draft = own()
    expect(draft.fieldList.value.map((f) => f.slot.id)).toEqual(['name', 'age', 'note'])
    expect(valueOf(draft, 'name')?.value).toBe('林默')
    expect(valueOf(draft, 'age')?.value).toBe(27)
    expect(valueOf(draft, 'note')?.value).toBe('')
    expect(valueOf(draft, 'name')?.mode).toBe('own')
    expect(draft.isGroup.value).toBe(false)
    expect(draft.dirty.value).toBe(false)
  })

  it('becomes dirty on a change and returns to clean when set back', () => {
    const draft = own()
    draft.setValue('name', '沈舟')
    expect(draft.dirty.value).toBe(true)
    expect(draft.isSlotDirty('name')).toBe(true)
    expect(draft.isSlotDirty('age')).toBe(false)
    draft.setValue('name', '林默')
    expect(draft.dirty.value).toBe(false)
  })

  it('sends only changed slots as serialized values', () => {
    const draft = own()
    draft.setValue('age', 30)
    expect(draft.toChanges()).toEqual({
      values: [{ slotId: 'age', valueJson: '30' }],
      aliases: null,
    })
  })

  it('sends null for a changed slot that is now empty', () => {
    const draft = own()
    draft.setValue('name', '   ')
    draft.setValue('age', null)
    expect(draft.toChanges().values).toEqual([
      { slotId: 'name', valueJson: null },
      { slotId: 'age', valueJson: null },
    ])
  })

  it('returns no changes when nothing differs from the baseline', () => {
    const draft = own()
    expect(draft.toChanges()).toEqual({ values: [], aliases: null })
  })

  it('treats a missing stored value as the default empty value', () => {
    const draft = own([])
    expect(valueOf(draft, 'name')?.value).toBe('')
    draft.setValue('name', '林默')
    expect(draft.toChanges().values).toEqual([{ slotId: 'name', valueJson: '"林默"' }])
  })

  it('ignores override and revert on an own entry', () => {
    const draft = own()
    draft.override('name')
    draft.revert('name')
    expect(valueOf(draft, 'name')?.mode).toBe('own')
    expect(draft.dirty.value).toBe(false)
  })
})

describe('useEntryDraft group entry', () => {
  it('starts inherited for group values and overridden for override values', () => {
    const draft = group([val('name', '"群組名"', 'group'), val('age', '40', 'override')])
    expect(draft.isGroup.value).toBe(true)
    expect(valueOf(draft, 'name')?.mode).toBe('inherited')
    expect(valueOf(draft, 'age')?.mode).toBe('overridden')
    expect(valueOf(draft, 'note')?.mode).toBe('inherited')
  })

  it('ignores edits to an inherited slot', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.setValue('name', '別的')
    expect(valueOf(draft, 'name')?.value).toBe('群組名')
    expect(draft.dirty.value).toBe(false)
  })

  it('override switches to overridden and keeps the displayed value', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.override('name')
    expect(valueOf(draft, 'name')?.mode).toBe('overridden')
    expect(valueOf(draft, 'name')?.value).toBe('群組名')
    expect(draft.isSlotDirty('name')).toBe(true)
    expect(draft.dirty.value).toBe(true)
  })

  it('sends the overridden value as a change', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.override('name')
    draft.setValue('name', '專案名')
    expect(draft.toChanges()).toEqual({
      values: [{ slotId: 'name', valueJson: '"專案名"' }],
      aliases: null,
    })
  })

  it('sends an override as a value even when the overridden value is empty', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.override('name')
    draft.setValue('name', '')
    expect(draft.toChanges().values).toEqual([{ slotId: 'name', valueJson: '""' }])
  })

  it('does not send an unchanged overridden slot', () => {
    const draft = group([val('name', '"群組名"', 'override')])
    expect(draft.dirty.value).toBe(false)
    expect(draft.toChanges().values).toEqual([])
  })

  it('reverts a baseline override by sending null and keeps the value until saved', () => {
    const draft = group([val('name', '"專案名"', 'override')])
    draft.revert('name')
    expect(valueOf(draft, 'name')?.mode).toBe('inherited')
    expect(valueOf(draft, 'name')?.value).toBe('專案名')
    expect(draft.isReverted('name')).toBe(true)
    expect(draft.dirty.value).toBe(true)
    expect(draft.toChanges().values).toEqual([{ slotId: 'name', valueJson: null }])
  })

  it('revert on a slot that was never overridden is a no-op', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.revert('name')
    expect(valueOf(draft, 'name')?.mode).toBe('inherited')
    expect(draft.isReverted('name')).toBe(false)
    expect(draft.dirty.value).toBe(false)
  })

  it('override then revert of a fresh slot returns to clean', () => {
    const draft = group([val('name', '"群組名"', 'group')])
    draft.override('name')
    draft.revert('name')
    expect(draft.dirty.value).toBe(false)
    expect(draft.toChanges().values).toEqual([])
  })
})

describe('useEntryDraft errors', () => {
  const required = [slot('name', '全名', 'TEXT', { required: true }, 0), slot('age', '年齡', 'NUMBER', {}, 1)]

  it('reports required own slots that are empty', () => {
    const draft = useEntryDraft(required)
    draft.reset({ source: 'own', values: [val('name', '""'), val('age', '27')] })
    expect(draft.errors()).toEqual({ name: requiredMessage() })
  })

  it('reports nothing when required slots have values', () => {
    const draft = useEntryDraft(required)
    draft.reset({ source: 'own', values: [val('name', '"林默"')] })
    expect(draft.errors()).toEqual({})
  })

  it('does not report inherited required slots', () => {
    const draft = useEntryDraft(required)
    draft.reset({ source: 'group', values: [] })
    expect(draft.errors()).toEqual({})
  })

  it('reports an overridden required slot that is empty', () => {
    const draft = useEntryDraft(required)
    draft.reset({ source: 'group', values: [] })
    draft.override('name')
    expect(draft.errors()).toEqual({ name: requiredMessage() })
  })
})

describe('useEntryDraft reset and discard', () => {
  it('discard restores the baseline', () => {
    const draft = own()
    draft.setValue('name', '沈舟')
    draft.discard()
    expect(valueOf(draft, 'name')?.value).toBe('林默')
    expect(draft.dirty.value).toBe(false)
  })

  it('reset re-bases on the new values', () => {
    const draft = own()
    draft.setValue('name', '沈舟')
    draft.reset({ source: 'own', values: [val('name', '"沈舟"')] })
    expect(valueOf(draft, 'name')?.value).toBe('沈舟')
    expect(draft.dirty.value).toBe(false)
    draft.discard()
    expect(valueOf(draft, 'name')?.value).toBe('沈舟')
  })

  it('reset after a save clears the revert hint', () => {
    const draft = group([val('name', '"專案名"', 'override')])
    draft.revert('name')
    draft.reset({ source: 'group', values: [val('name', '"群組名"', 'group')] })
    expect(draft.isReverted('name')).toBe(false)
    expect(draft.dirty.value).toBe(false)
  })
})

describe('useEntryDraft project fields on a group entry', () => {
  const groupSlots = [slot('name', '全名', 'TEXT', { origin: 'group' }, 0), slot('age', '年齡', 'NUMBER', { origin: 'group' }, 1)]
  const projectSlots = [
    slot('nick', '外號', 'TEXT', { origin: 'project' }, 0),
    slot('motto', '座右銘', 'TEXT', { origin: 'project', required: true }, 1),
  ]

  function groupWithProject(values: EffectiveValue[]) {
    const draft = useEntryDraft([...projectSlots, ...groupSlots])
    draft.reset({ source: 'group', values })
    return draft
  }

  it('lists group fields first, then project fields, each in its own sort order', () => {
    const draft = groupWithProject([])
    expect(draft.fieldList.value.map((f) => f.slot.id)).toEqual(['name', 'age', 'nick', 'motto'])
  })

  it('shows project fields as own, even when the value came from the project', () => {
    const draft = groupWithProject([val('name', '"群組名"', 'group'), val('nick', '"小林"', 'project')])
    expect(valueOf(draft, 'nick')?.mode).toBe('own')
    expect(valueOf(draft, 'nick')?.value).toBe('小林')
    expect(valueOf(draft, 'name')?.mode).toBe('inherited')
  })

  it('edits project fields without override and sends them as values', () => {
    const draft = groupWithProject([val('name', '"群組名"', 'group')])
    draft.setValue('nick', '小林')
    expect(draft.isSlotDirty('nick')).toBe(true)
    expect(draft.toChanges()).toEqual({ values: [{ slotId: 'nick', valueJson: '"小林"' }], aliases: null })
  })

  it('sends null when a project field is cleared', () => {
    const draft = groupWithProject([val('nick', '"小林"', 'project')])
    draft.setValue('nick', '')
    expect(draft.toChanges().values).toEqual([{ slotId: 'nick', valueJson: null }])
  })

  it('does not send an unchanged project field and ignores override and revert on it', () => {
    const draft = groupWithProject([val('nick', '"小林"', 'project')])
    draft.override('nick')
    draft.revert('nick')
    expect(valueOf(draft, 'nick')?.mode).toBe('own')
    expect(draft.toChanges().values).toEqual([])
    expect(draft.dirty.value).toBe(false)
  })

  it('reports an empty required project field', () => {
    const draft = groupWithProject([])
    expect(draft.errors()).toEqual({ motto: requiredMessage() })
  })

  it('keeps group fields inherited while saving a project field alongside them', () => {
    const draft = groupWithProject([val('name', '"群組名"', 'group')])
    draft.setValue('name', '不會寫入')
    draft.setValue('motto', '凡事向前')
    expect(draft.toChanges().values).toEqual([{ slotId: 'motto', valueJson: '"凡事向前"' }])
  })
})
