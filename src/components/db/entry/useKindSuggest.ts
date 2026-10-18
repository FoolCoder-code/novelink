import { reactive, ref, type Ref } from 'vue'

export const NEW_KIND = 'new'

// Suggestion state for every kind field, keyed by relation id or NEW_KIND for the add form.
export function useKindSuggest(idPrefix: string, kinds: Ref<string[]>, newKind: Ref<string>) {
  const kindText = reactive<Record<string, string>>({})
  const focusedKey = ref<string | null>(null)
  const kindActive = ref(-1)

  function queryOf(key: string): string {
    return key === NEW_KIND ? newKind.value : (kindText[key] ?? '')
  }

  // Suggestions come from the project and its group. The exact typed text is not repeated.
  function kindOptions(key: string): string[] {
    if (focusedKey.value !== key) return []
    const q = queryOf(key).trim()
    return kinds.value.filter((k) => k !== q && k.includes(q)).slice(0, 8)
  }

  function kindListId(key: string): string {
    return `${idPrefix}-kinds-${key}`
  }

  function kindOptionId(key: string, i: number): string {
    return `${idPrefix}-kind-${key}-${i}`
  }

  function kindActiveId(key: string): string | undefined {
    return kindActive.value >= 0 && kindOptions(key)[kindActive.value] ? kindOptionId(key, kindActive.value) : undefined
  }

  function openKinds(key: string) {
    focusedKey.value = key
    kindActive.value = -1
  }

  function closeKinds() {
    focusedKey.value = null
    kindActive.value = -1
  }

  function setKindText(key: string, text: string) {
    if (key === NEW_KIND) newKind.value = text
    else kindText[key] = text
  }

  function moveKindActive(key: string, step: number) {
    const count = kindOptions(key).length
    kindActive.value = (kindActive.value + step + count) % count
  }

  return {
    kindText,
    kindActive,
    kindOptions,
    kindListId,
    kindOptionId,
    kindActiveId,
    openKinds,
    closeKinds,
    setKindText,
    moveKindActive,
  }
}

export type KindSuggest = ReturnType<typeof useKindSuggest>
