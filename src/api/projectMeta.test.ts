import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LANGUAGE_PATTERN,
  PROJECT_META_EMPTY,
  PROJECT_META_LIMITS,
  getProjectMeta,
  projectMetaErrors,
  setProjectMeta,
  type ProjectMeta,
} from './projectMeta'
import { call } from './ipc'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'

vi.mock('./ipc', () => ({ call: vi.fn() }))

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

beforeEach(() => {
  vi.mocked(call).mockReset()
  resetSaveStamp()
})

describe('project metadata wrappers', () => {
  it('reads the metadata without a payload', async () => {
    vi.mocked(call).mockResolvedValueOnce(PROJECT_META_EMPTY)
    await expect(getProjectMeta()).resolves.toBe(PROJECT_META_EMPTY)
    expect(call).toHaveBeenLastCalledWith('project_meta_get')
  })

  it('sends the patch and stamps the save', async () => {
    vi.mocked(call).mockResolvedValue(PROJECT_META_EMPTY)
    const patch = { title: '灰港之夜', subjects: ['奇幻'] }
    await setProjectMeta(patch)
    expect(call).toHaveBeenLastCalledWith('project_meta_set', { patch })
    expect(lastSavedAt.value).not.toBeNull()
  })
})

describe('project metadata contract', () => {
  it('lists the Rust commands the wrappers call', () => {
    const lib = read('src-tauri/src/lib.rs')
    expect(lib).toContain('commands::project_meta::project_meta_get,')
    expect(lib).toContain('commands::project_meta::project_meta_set,')
  })

  it('matches the text, subject and language limits in project_meta.rs', () => {
    const rust = read('src-tauri/src/db/project_meta.rs')
    const constant = (name: string) => Number(rust.match(new RegExp(`const ${name}: usize = (\\d+);`))![1])
    expect(PROJECT_META_LIMITS.text).toBe(constant('MAX_TEXT'))
    expect(PROJECT_META_LIMITS.subjects).toBe(constant('MAX_SUBJECTS'))
    expect(PROJECT_META_LIMITS.subject).toBe(constant('MAX_SUBJECT'))
    expect(rust).toContain('fn valid_language')
    expect(LANGUAGE_PATTERN.test('zh-Hant')).toBe(true)
  })

  it('keeps the empty value in step with the Rust fields', () => {
    const rust = read('src-tauri/src/db/project_meta.rs')
    const struct = rust.match(/pub struct ProjectMeta \{([\s\S]*?)\n\}/)![1]!
    const fields = [...struct.matchAll(/pub (\w+):/g)].map((m) => m[1]!)
    const keys: (keyof ProjectMeta)[] = Object.keys(PROJECT_META_EMPTY) as (keyof ProjectMeta)[]
    expect(keys.sort()).toEqual(fields.map((f) => f.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())).sort())
  })
})

describe('projectMetaErrors', () => {
  const base: ProjectMeta = { ...PROJECT_META_EMPTY, subjects: [] }

  it('accepts an empty record and the common language codes', () => {
    expect(projectMetaErrors(base).size).toBe(0)
    for (const language of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko', 'en-GB']) {
      expect(projectMetaErrors({ ...base, language }).size).toBe(0)
    }
  })

  it('flags a malformed language code', () => {
    expect(projectMetaErrors({ ...base, language: 'english!' })).toEqual(new Set(['language']))
    expect(projectMetaErrors({ ...base, language: 'e' })).toEqual(new Set(['language']))
  })

  it('flags a text field longer than the limit, counting code points', () => {
    const atLimit = '字'.repeat(200)
    expect(projectMetaErrors({ ...base, title: atLimit }).size).toBe(0)
    expect(projectMetaErrors({ ...base, title: `${atLimit}字` })).toEqual(new Set(['title']))
    expect(projectMetaErrors({ ...base, rights: 'x'.repeat(201) })).toEqual(new Set(['rights']))
  })

  it('flags too many subjects, an overlong subject, or a blank one', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => `s${i}`)
    expect(projectMetaErrors({ ...base, subjects: fifty }).size).toBe(0)
    expect(projectMetaErrors({ ...base, subjects: [...fifty, 'extra'] })).toEqual(new Set(['subjects']))
    expect(projectMetaErrors({ ...base, subjects: ['字'.repeat(61)] })).toEqual(new Set(['subjects']))
    expect(projectMetaErrors({ ...base, subjects: ['  '] })).toEqual(new Set(['subjects']))
  })
})
