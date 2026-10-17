import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveMentions } from './mention'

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
