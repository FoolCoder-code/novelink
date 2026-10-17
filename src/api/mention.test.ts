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
  it('sends the refs in one call and returns the results in order', async () => {
    const results = [{ status: 'ok', displayText: '林默', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1' }]
    call.mockResolvedValue(results)
    await expect(resolveMentionIds([{ entryId: 'e1' }])).resolves.toEqual(results)
    expect(call).toHaveBeenCalledWith('mention_resolve_ids', { refs: [{ entryId: 'e1' }] })
  })
})

describe('convertLiteralMentions', () => {
  it('sends the texts to the conversion command', async () => {
    call.mockResolvedValue(['見 \uE000e:e1\uE001'])
    await expect(convertLiteralMentions(['見 @hero'])).resolves.toEqual(['見 \uE000e:e1\uE001'])
    expect(call).toHaveBeenCalledWith('mention_convert_literal_mentions', { texts: ['見 @hero'] })
  })
})
