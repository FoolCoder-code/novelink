import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useEditorDefaultsStore } from './editorDefaults'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('editor defaults store', () => {
  it('starts at the design values when nothing is stored', async () => {
    const store = useEditorDefaultsStore()
    await store.load()
    expect(store.lineHeight).toBe(30)
    expect(store.paragraphIndent).toBe(true)
    expect(store.autosave).toBe(5)
    expect(store.spellcheck).toBe(true)
    expect(store.spellLanguage).toBe('follow')
  })

  it('reads each stored value', async () => {
    const stored: Record<string, string> = {
      editorLineHeight: '24',
      editorParagraphIndent: 'false',
      editorAutosaveSeconds: '30',
      editorSpellcheck: 'false',
      editorSpellLanguage: '"en-US"',
    }
    vi.mocked(getSetting).mockImplementation(async (key) => stored[key] ?? null)
    const store = useEditorDefaultsStore()
    await store.load()
    expect(store.lineHeight).toBe(24)
    expect(store.paragraphIndent).toBe(false)
    expect(store.autosave).toBe(30)
    expect(store.spellcheck).toBe(false)
    expect(store.spellLanguage).toBe('en-US')
  })

  it('falls back per key when stored values are invalid', async () => {
    const stored: Record<string, string> = {
      editorLineHeight: '99',
      editorParagraphIndent: '"yes"',
      editorAutosaveSeconds: '7',
      editorSpellcheck: '{not json',
      editorSpellLanguage: '"fr-FR"',
    }
    vi.mocked(getSetting).mockImplementation(async (key) => stored[key] ?? null)
    const store = useEditorDefaultsStore()
    await store.load()
    expect(store.lineHeight).toBe(30)
    expect(store.paragraphIndent).toBe(true)
    expect(store.autosave).toBe(5)
    expect(store.spellcheck).toBe(true)
    expect(store.spellLanguage).toBe('follow')
  })

  it('falls back when reading the registry throws', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('offline'))
    const store = useEditorDefaultsStore()
    await store.load()
    expect(store.lineHeight).toBe(30)
  })

  it('saves a changed value as JSON under its own key', async () => {
    const store = useEditorDefaultsStore()
    await store.setLineHeight(26)
    await store.setAutosave(60)
    await store.setSpellLanguage('zh-TW')
    expect(store.lineHeight).toBe(26)
    expect(setSetting).toHaveBeenCalledWith('editorLineHeight', '26')
    expect(setSetting).toHaveBeenCalledWith('editorAutosaveSeconds', '60')
    expect(setSetting).toHaveBeenCalledWith('editorSpellLanguage', '"zh-TW"')
  })

  it('restores the previous value and shows one toast when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const store = useEditorDefaultsStore()
    await store.setParagraphIndent(false)
    expect(store.paragraphIndent).toBe(true)
    expect(useToastStore().current).not.toBeNull()
  })
})
