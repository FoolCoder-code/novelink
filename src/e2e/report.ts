/** One smoke check. `ok` false means it failed and `detail` says why. */
export interface SmokeResult {
  name: string
  ok: boolean
  detail: string
  screenshot?: string
}

export interface SmokeSummary {
  total: number
  passed: number
  failed: string[]
}

/** Counts results and lists the names of the failed checks, in run order. */
export function summarize(results: readonly SmokeResult[]): SmokeSummary {
  const failed = results.filter((r) => !r.ok).map((r) => r.name)
  return { total: results.length, passed: results.length - failed.length, failed }
}

/** Zero only when at least one check ran and every check passed. */
export function exitCodeFor(results: readonly SmokeResult[]): number {
  return results.length > 0 && results.every((r) => r.ok) ? 0 : 1
}

/** One line per check, then a total line. Failed checks carry their detail. */
export function renderSummary(results: readonly SmokeResult[]): string {
  const { total, passed } = summarize(results)
  const lines = results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : ` - ${r.detail}`}`)
  lines.push(`${passed}/${total} passed`)
  return lines.join('\n')
}
