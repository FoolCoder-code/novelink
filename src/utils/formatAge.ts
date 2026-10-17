type Label = (zh: string, en: string) => string

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Coarse age for a past timestamp, such as "12 分鐘前". Future times read as "just now". */
export function formatAge(timestamp: number, now: number, label: Label): string {
  const elapsed = now - timestamp
  if (elapsed < MINUTE) return label('剛剛', 'just now')
  if (elapsed < HOUR) {
    const minutes = Math.floor(elapsed / MINUTE)
    return label(`${minutes} 分鐘前`, `${minutes} min ago`)
  }
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR)
    return label(`${hours} 小時前`, `${hours} h ago`)
  }
  const days = Math.floor(elapsed / DAY)
  return label(`${days} 天前`, `${days} d ago`)
}
