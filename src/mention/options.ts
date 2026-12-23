import { listDerivedAliases } from '@/api/timeline'
import { labelNow } from '@/i18n/label'
import { refKey, type MentionRef } from './anchors'

export interface MentionOption {
  key: string
  text: string
  detail: string
  ref: MentionRef
}

/**
 * What a mention could show instead: the entry's own name and each alias value it holds. A mention that comes through a
 * relation also offers the parts of that relation. Without `aliases` only the alias in use is among them. A failed read goes to `onError` and leaves the name.
 */
export async function mentionOptions(ref: MentionRef, name: string, aliases: boolean, onError: (error: unknown) => void): Promise<MentionOption[]> {
  const holder = ref.entryId
  const option = (text: string, detail: string, to: MentionRef): MentionOption => ({ key: refKey(to), text, detail, ref: to })
  const options = [option(name, labelNow('主要', 'Primary'), { entryId: holder })]
  try {
    for (const alias of await listDerivedAliases(holder)) {
      const through = ref.relation?.id === alias.relationId || (ref.aliasValueId !== undefined && alias.valueIds.includes(ref.aliasValueId))
      if (through) {
        const part = (part: 'target' | 'kind') => ({ entryId: holder, relation: { id: alias.relationId, part } })
        options.push(option(name, `${labelNow('對方名稱', 'The entry')}:${alias.otherHandle}`, part('target')))
        options.push(option(alias.head, `${labelNow('關係名稱', 'The relation')}:${alias.otherHandle}`, part('kind')))
      }
      for (const v of alias.values) if (aliases || v.id === ref.aliasValueId) options.push(option(v.text, `${labelNow('關係', 'Relation')}:${alias.otherHandle}`, { entryId: holder, aliasValueId: v.id }))
    }
  } catch (error) {
    onError(error)
  }
  return options
}
