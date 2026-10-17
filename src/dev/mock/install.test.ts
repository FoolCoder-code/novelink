import { describe, expect, it } from 'vitest'
import { parseMockParams } from './install'
import { installDevMock } from './install'

describe('parseMockParams', () => {
  it('returns null without the mock switch', () => {
    expect(parseMockParams('?theme=dark')).toBeNull()
  })

  it('defaults to a light project in primary Chinese', () => {
    expect(parseMockParams('?mock')).toEqual({
      scope: 'project',
      empty: false,
      theme: 'light',
      lang: 'zh',
      fontBase: null,
      key: null,
      clickText: null,
    })
  })

  it('reads group, dark, bilingual and mock actions', () => {
    const params = parseMockParams('?mock&kind=group&theme=dark&lang=zh%2Ben&key=mod%2Bk&clickText=新增事件&fontBase=http%3A%2F%2F127.0.0.1%3A9%2Ffonts&empty=1')
    expect(params).toMatchObject({
      scope: 'group',
      theme: 'dark',
      lang: 'zh+en',
      key: 'mod+k',
      clickText: '新增事件',
      fontBase: 'http://127.0.0.1:9/fonts',
      empty: true,
    })
  })

  it('reads the English language switch', () => {
    expect(parseMockParams('?mock&lang=en')?.lang).toBe('en')
  })
})

describe('installDevMock', () => {
  it('does nothing without the mock switch', () => {
    const target = {} as Window
    expect(installDevMock('?theme=dark', target)).toBe(false)
    expect('__TAURI_INTERNALS__' in target).toBe(false)
  })

  it('never replaces the Tauri runtime', () => {
    const target = { __TAURI_INTERNALS__: { invoke: () => undefined } } as unknown as Window
    const before = (target as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__
    expect(installDevMock('?mock', target)).toBe(false)
    expect((target as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__).toBe(before)
  })
})
