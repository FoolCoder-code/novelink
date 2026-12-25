import { useLabel } from '@/i18n/label'
import { GREGORIAN } from './rulesetMath'

/** The built-in Gregorian calendar is named in the interface languages; every other calendar by the name its author gave. */
export function useRulesetName() {
  const label = useLabel()
  return (ruleset: { id: string; name: string }) => (ruleset.id === GREGORIAN.id ? label('公曆', 'Gregorian') : ruleset.name)
}
