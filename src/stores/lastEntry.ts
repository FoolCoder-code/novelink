import { defineStore } from 'pinia'

// Keyed by the type's base path (for example `/db/t-char`), so project and group scopes stay apart.
export const useLastEntryStore = defineStore('lastEntry', () => {
  const paths = new Map<string, string>()

  function remember(typeBase: string, entryPath: string) {
    paths.set(typeBase, entryPath)
  }

  function recall(typeBase: string): string | undefined {
    return paths.get(typeBase)
  }

  return { remember, recall }
})
