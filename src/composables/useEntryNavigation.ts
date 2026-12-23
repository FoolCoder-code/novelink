import { useSessionStore } from '@/stores/session'

/** Builds the path of an entry. It opens on its profile, whatever tab was open before. */
export function useEntryNavigation() {
  const session = useSessionStore()

  function entryPath(typeId: string, entryId: string): string {
    return `${session.kind === 'group' ? '/group/db' : '/db'}/${typeId}/${entryId}`
  }

  return { entryPath }
}
