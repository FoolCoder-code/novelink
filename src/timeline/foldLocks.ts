/** A fold state the user locked on a lane or a calendar, kept over scale changes and restarts. Absent means automatic. */
export type FoldLock = 'open' | 'closed'

const storageKey = (scope: string) => `novelink.timelineFoldLocks.${scope}`

/** The locks of one project or group, by lane or calendar key. Bad or missing data reads as none. */
export function readFoldLocks(scope: string): Record<string, FoldLock> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey(scope)) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return {}
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, FoldLock] => entry[1] === 'open' || entry[1] === 'closed'))
  } catch {
    return {}
  }
}

export function writeFoldLocks(scope: string, locks: Record<string, FoldLock>) {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(locks))
  } catch {
    /* Storage full or off: the lock lasts until the page closes. */
  }
}
