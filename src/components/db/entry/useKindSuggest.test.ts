import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { NEW_KIND, useKindSuggest } from './useKindSuggest'

function setup(kinds = ['隸屬', '同伴', '師徒']) {
  const kindList = ref(kinds)
  const newKind = ref('')
  return { kindList, newKind, suggest: useKindSuggest('p', kindList, newKind) }
}

describe('useKindSuggest', () => {
  it('suggests nothing until the field is focused', () => {
    const { suggest } = setup()
    expect(suggest.kindOptions('r1')).toEqual([])
    suggest.openKinds('r1')
    expect(suggest.kindOptions('r1')).toEqual(['隸屬', '同伴', '師徒'])
  })

  it('filters suggestions by the typed text and hides the exact match', () => {
    const { suggest } = setup()
    suggest.openKinds('r1')
    suggest.setKindText('r1', '同')
    expect(suggest.kindOptions('r1')).toEqual(['同伴'])
    suggest.setKindText('r1', '隸屬')
    expect(suggest.kindOptions('r1')).toEqual([])
  })

  it('keeps the add form text in newKind and filters by it', () => {
    const { suggest, newKind } = setup()
    suggest.openKinds(NEW_KIND)
    suggest.setKindText(NEW_KIND, '師')
    expect(newKind.value).toBe('師')
    expect(suggest.kindOptions(NEW_KIND)).toEqual(['師徒'])
    expect(suggest.kindText[NEW_KIND]).toBeUndefined()
  })

  it('caps suggestions at eight', () => {
    const many = Array.from({ length: 12 }, (_, i) => `k${i}`)
    const { suggest } = setup(many)
    suggest.openKinds('r1')
    suggest.setKindText('r1', 'k')
    expect(suggest.kindOptions('r1')).toHaveLength(8)
  })

  it('moves the active option and wraps at both ends', () => {
    const { suggest } = setup()
    suggest.openKinds('r1')
    suggest.moveKindActive('r1', 1)
    expect(suggest.kindActive.value).toBe(0)
    suggest.moveKindActive('r1', -1)
    expect(suggest.kindActive.value).toBe(2)
  })

  it('exposes an active id only for a real option', () => {
    const { suggest } = setup()
    suggest.openKinds('r1')
    expect(suggest.kindActiveId('r1')).toBeUndefined()
    suggest.moveKindActive('r1', 1)
    expect(suggest.kindActiveId('r1')).toBe('p-kind-r1-0')
  })

  it('names the listbox per field', () => {
    const { suggest } = setup()
    expect(suggest.kindListId('r1')).toBe('p-kinds-r1')
    expect(suggest.kindOptionId('r1', 3)).toBe('p-kind-r1-3')
  })

  it('closes the list and resets the active option', () => {
    const { suggest } = setup()
    suggest.openKinds('r1')
    suggest.moveKindActive('r1', 1)
    suggest.closeKinds()
    expect(suggest.kindOptions('r1')).toEqual([])
    expect(suggest.kindActive.value).toBe(-1)
  })
})
