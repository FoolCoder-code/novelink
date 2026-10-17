import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveEntry, type EntrySaved } from '@/api/save'
import { listEntryAliases, type EffectiveAlias } from '@/api/world'
import { useToastStore } from '@/stores/toast'
import AliasEditor from './AliasEditor.vue'

vi.mock('@/api/save')
vi.mock('@/api/world')

const aliases: EffectiveAlias[] = [
  { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
  { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
  { id: 'p1', text: '碼頭的外地人', isPrimary: false, key: null, origin: 'project' },
]

function savedFrom(list: EffectiveAlias[]): EntrySaved {
  return {
    entry: { id: 'e1', typeId: 't1', handle: 'Test', name: 'Test', source: 'own', handleSync: false, createdAt: 1, updatedAt: 1 },
    values: [],
    aliases: list,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function mountEditor(list: EffectiveAlias[] = aliases) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(AliasEditor, {
    props: { entryId: 'e1', aliases: list },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  return { wrapper, toast: useToastStore() }
}

type Wrapper = ReturnType<typeof mountEditor>['wrapper']

const textInputs = (w: Wrapper) => w.findAll('input[aria-label="別名 Alias"]')
const keyInputs = (w: Wrapper) => w.findAll('input[aria-label="別名鍵 Alias key"]')
const radios = (w: Wrapper) => w.findAll('input[type="radio"]')

async function submitAdd(w: Wrapper, text: string) {
  await w.find('.ae__add input').setValue(text)
  await w.find('.ae__add').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listEntryAliases).mockResolvedValue(aliases)
})

describe('AliasEditor rows', () => {
  it('shows the empty state without aliases', () => {
    const { wrapper } = mountEditor([])
    expect(wrapper.text()).toContain('尚無別名')
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it('renders group rows as read-only text with the group marker', () => {
    const { wrapper } = mountEditor()
    const group = wrapper.findAll('li')[1]
    expect(group.text()).toContain('↓ 群組')
    expect(group.find('input').exists()).toBe(false)
    expect(group.find('button').exists()).toBe(false)
  })

  it('marks project rows and gives every editable row a key input', () => {
    const { wrapper } = mountEditor()
    const project = wrapper.findAll('li')[2]
    expect(project.text()).toContain('本專案')
    expect(keyInputs(wrapper)).toHaveLength(2)
    expect(keyInputs(wrapper)[0].attributes('placeholder')).toBe('—')
    expect(project.find('input[type="radio"]').exists()).toBe(false)
  })

  it('shows a radio only on own rows and checks the primary', () => {
    const { wrapper } = mountEditor()
    expect(radios(wrapper)).toHaveLength(1)
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(true)
  })
})

describe('AliasEditor add', () => {
  it('saves a new alias with a null id and makes the first one primary', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom([]))
    const { wrapper } = mountEditor([])
    await submitAdd(wrapper, '  船夫  ')
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [{ id: null, text: '船夫', key: null, isPrimary: true }],
    })
  })

  it('keeps every existing alias with its key when adding', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const { wrapper } = mountEditor()
    await submitAdd(wrapper, '船夫')
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默', key: null, isPrimary: true },
        { id: 'g1', text: '默', key: null, isPrimary: false },
        { id: 'p1', text: '碼頭的外地人', key: null, isPrimary: false },
        { id: null, text: '船夫', key: null, isPrimary: false },
      ],
    })
  })

  it('toasts and skips the API for empty or duplicate text', async () => {
    const { wrapper, toast } = mountEditor()
    await submitAdd(wrapper, '   ')
    expect(toast.current).toMatchObject({ text: '別名不可為空', kind: 'error' })
    await submitAdd(wrapper, '默')
    expect(toast.current).toMatchObject({ text: '別名重複', kind: 'error' })
    expect(saveEntry).not.toHaveBeenCalled()
  })
})

describe('AliasEditor rename', () => {
  it('commits on blur with the full list and keys carried', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默默', key: null, isPrimary: true },
        { id: 'g1', text: '默', key: null, isPrimary: false },
        { id: 'p1', text: '碼頭的外地人', key: null, isPrimary: false },
      ],
    })
  })

  it('commits on Enter', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('keydown.enter')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledTimes(1)
  })

  it('does not call the API when blurred unchanged', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('restores the stored text on Esc without calling the API', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(textInputs(wrapper)[0].element).toHaveProperty('value', '林默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('toasts and restores the row for an empty or duplicate name', async () => {
    const { wrapper, toast } = mountEditor()
    await textInputs(wrapper)[0].setValue('  ')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '別名不可為空', kind: 'error' })
    expect(textInputs(wrapper)[0].element).toHaveProperty('value', '林默')

    await textInputs(wrapper)[0].setValue('默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '別名重複', kind: 'error' })
    expect(saveEntry).not.toHaveBeenCalled()
  })
})

describe('AliasEditor key', () => {
  it('saves a key on the row and keeps the others', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const { wrapper } = mountEditor()
    await keyInputs(wrapper)[0].setValue('林')
    await keyInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默', key: '林', isPrimary: true },
        { id: 'g1', text: '默', key: null, isPrimary: false },
        { id: 'p1', text: '碼頭的外地人', key: null, isPrimary: false },
      ],
    })
  })

  it('sends a cleared key as null', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const keyed = aliases.map((a) => (a.id === 'a1' ? { ...a, key: 'lin' } : a))
    const { wrapper } = mountEditor(keyed)
    await keyInputs(wrapper)[0].setValue('  ')
    await keyInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', expect.objectContaining({
      aliases: expect.arrayContaining([expect.objectContaining({ id: 'a1', key: null })]),
    }))
  })

  it('toasts and skips the API for an invalid or used key', async () => {
    const { wrapper, toast } = mountEditor()
    await keyInputs(wrapper)[0].setValue('a@b')
    await keyInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ kind: 'error' })
    expect(keyInputs(wrapper)[0].element).toHaveProperty('value', '')

    await keyInputs(wrapper)[1].setValue('k'.repeat(21))
    await keyInputs(wrapper)[1].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ kind: 'error' })

    const keyed = aliases.map((a) => (a.id === 'p1' ? { ...a, key: 'lin' } : a))
    const other = mountEditor(keyed)
    await keyInputs(other.wrapper)[0].setValue('lin')
    await keyInputs(other.wrapper)[0].trigger('blur')
    await flushPromises()
    expect(other.toast.current).toMatchObject({ text: '鍵已被使用', kind: 'error' })
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('restores the key on Esc without calling the API', async () => {
    const { wrapper } = mountEditor()
    await keyInputs(wrapper)[0].setValue('林')
    await keyInputs(wrapper)[0].trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(keyInputs(wrapper)[0].element).toHaveProperty('value', '')
    expect(saveEntry).not.toHaveBeenCalled()
  })
})

describe('AliasEditor primary and remove', () => {
  it('moves the primary when another own radio is chosen', async () => {
    const own: EffectiveAlias[] = [
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'a2', text: '船夫', isPrimary: false, key: null, origin: 'own' },
    ]
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(own))
    const { wrapper } = mountEditor(own)
    await radios(wrapper)[1].setValue(true)
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默', key: null, isPrimary: false },
        { id: 'a2', text: '船夫', key: null, isPrimary: true },
      ],
    })
  })

  it('promotes the first own alias when the primary is removed', async () => {
    const own: EffectiveAlias[] = [
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'a2', text: '船夫', isPrimary: false, key: null, origin: 'own' },
    ]
    vi.mocked(saveEntry).mockResolvedValue(savedFrom([own[1]]))
    const { wrapper } = mountEditor(own)
    await wrapper.findAll('button.nl-pill__x')[0].trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [{ id: 'a2', text: '船夫', key: null, isPrimary: true }],
    })
  })

  it('removes a project alias without touching the primary', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases.slice(0, 2)))
    const { wrapper } = mountEditor()
    await wrapper.findAll('li')[2].find('button').trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默', key: null, isPrimary: true },
        { id: 'g1', text: '默', key: null, isPrimary: false },
      ],
    })
  })

  it('blocks removing the primary when no other own alias can take over', async () => {
    const { wrapper, toast } = mountEditor([
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
    ])
    await wrapper.findAll('button.nl-pill__x')[0].trigger('click')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '請先指定另一個主要別名', kind: 'error' })
    expect(saveEntry).not.toHaveBeenCalled()
  })

  it('allows removing the only alias', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom([]))
    const { wrapper } = mountEditor([{ id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' }])
    await wrapper.findAll('button.nl-pill__x')[0].trigger('click')
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledWith('e1', { values: [], aliases: [] })
  })
})

describe('AliasEditor save flow', () => {
  it('emits changed with the saved aliases and rebuilds the rows from them', async () => {
    const returned: EffectiveAlias[] = [
      { id: 'a1', text: '林默默', isPrimary: true, key: null, origin: 'own' },
      { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
      { id: 'p1', text: '碼頭的外地人', isPrimary: false, key: null, origin: 'project' },
    ]
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(returned))
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(wrapper.emitted('changed')?.[0]).toEqual([returned])
    expect(textInputs(wrapper)[0].element).toHaveProperty('value', '林默默')
  })

  it('serializes actions and reads the server state after each save', async () => {
    const first = deferred<EntrySaved>()
    const second = deferred<EntrySaved>()
    vi.mocked(saveEntry).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { wrapper } = mountEditor()

    await submitAdd(wrapper, '船夫')
    expect(textInputs(wrapper)[0].attributes('disabled')).toBeDefined()
    wrapper.findAll('li')[2].find('button').element.dispatchEvent(new Event('click'))
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledTimes(1)

    const added: EffectiveAlias = { id: 'n1', text: '船夫', isPrimary: false, key: null, origin: 'own' }
    first.resolve(savedFrom([...aliases, added]))
    await flushPromises()
    expect(saveEntry).toHaveBeenCalledTimes(2)
    expect(vi.mocked(saveEntry).mock.calls[1][1]).toEqual({
      values: [],
      aliases: [
        { id: 'a1', text: '林默', key: null, isPrimary: true },
        { id: 'g1', text: '默', key: null, isPrimary: false },
        { id: 'n1', text: '船夫', key: null, isPrimary: false },
      ],
    })
    second.resolve(savedFrom([aliases[0], aliases[1], added]))
    await flushPromises()
    expect(textInputs(wrapper)[0].attributes('disabled')).toBeUndefined()
  })

  it('pushes the API message as a toast, then reloads the server state', async () => {
    vi.mocked(saveEntry).mockRejectedValue({ code: 'invalid', message: '別名格式錯誤' })
    const { wrapper, toast } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '別名格式錯誤', kind: 'error' })
    expect(listEntryAliases).toHaveBeenCalledWith('e1')
    expect(textInputs(wrapper)[0].element).toHaveProperty('value', '林默')
  })

  it('uses the generic message for an unknown failure', async () => {
    vi.mocked(saveEntry).mockRejectedValue(new Error('boom'))
    const { wrapper, toast } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await textInputs(wrapper)[0].trigger('blur')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '操作失敗，請再試一次', kind: 'error' })
  })
})
