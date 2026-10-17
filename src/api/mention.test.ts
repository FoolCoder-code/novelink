import { beforeEach, describe, expect, it, vi } from 'vitest'
import { convertLiteralMentions, resolveMentionIds, resolveMentions } from './mention'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

beforeEach(() => call.mockReset())

describe('resolveMentions', () => {
  it('sends every text in one batch call', async () => {
    call.mockResolvedValue([])
    await resolveMentions(['@hero', '@ann:title:mira'])
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('mention_resolve_many', { texts: ['@hero', '@ann:title:mira'] })
  })

  it('returns the results in the order sent', async () => {
    const results = [{ status: 'unresolved', reason: { code: 'unknownHandle' } }]
    call.mockResolvedValue(results)
    await expect(resolveMentions(['@x'])).resolves.toEqual(results)
  })
})

describe('resolveMentionIds', () => {
  it('sends refs as camelCase JSON in one call', async () => {
    call.mockResolvedValue([])
    await resolveMentionIds([{ entryId: 'e1' }, { entryId: 'h1', relationId: 'r1', idx: 2 }])
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('mention_resolve_ids', {
      refs: [{ entryId: 'e1' }, { entryId: 'h1', relationId: 'r1', idx: 2 }],
    })
  })

  it('returns the results in the order sent', async () => {
    const results = [{ status: 'entryMissing', displayText: null, handle: null, name: null, typeId: null, entryId: 'x' }]
    call.mockResolvedValue(results)
    await expect(resolveMentionIds([{ entryId: 'x' }])).resolves.toEqual(results)
  })
})

describe('convertLiteralMentions', () => {
  it('sends the texts in one call and returns them in order', async () => {
    call.mockResolvedValue(['\uE000e:a\uE001'])
    await expect(convertLiteralMentions(['@hero'])).resolves.toEqual(['\uE000e:a\uE001'])
    expect(call).toHaveBeenCalledWith('mention_convert_literals', { texts: ['@hero'] })
  })
})
