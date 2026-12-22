/** Case and the ways to write the same accented letter make no difference. The backend folds handles alike. */
const fold = (text: string) => text.normalize('NFC').toLowerCase()

/**
 * Tells whether one of the texts holds the query. An empty query finds everything.
 * Every search for an entry passes its name and its handle, so all parts of the app find the same ones.
 */
export function nameFinder(query: string): (...texts: (string | null | undefined)[]) => boolean {
  const wanted = fold(query.trim())
  return (...texts) => wanted === '' || texts.some((text) => text != null && fold(text).includes(wanted))
}

const collator = new Intl.Collator('zh-Hant')

/** The order of names in every list. */
export const compareNames = (a: string, b: string): number => collator.compare(a, b)
