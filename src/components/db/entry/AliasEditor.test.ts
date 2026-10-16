import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveEntry, type EntrySaved } from '@/api/save'
import { getTypeCounts } from '@/api/summary'
import { listTypes, type EffectiveAlias } from '@/api/world'
import { useDirtyStore } from '@/stores/dirty'
import AliasEditor from './AliasEditor.vue'

vi.mock('@/api/save')
vi.mock('@/api/summary')
vi.mock('@/api/world')
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))

const aliases: EffectiveAlias[] = [
  { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
  { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
  { id: 'p1', text: '碼頭的外地人', isPrimary: false, key: null, origin: 'project' },
]

function savedFrom(list: EffectiveAlias[]): EntrySaved {
  return {
    entry: { id: 'e1', typeId: 't1', handle: 'e1', source: 'own', createdAt: 1, updatedAt: 1 },
    values: [],
    aliases: list,
  }
}

function mountEditor(list: EffectiveAlias[] = aliases) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(AliasEditor, {
    props: { entryId: 'e1', aliases: list },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  return { wrapper, dirty: useDirtyStore() }
}

function textInputs(wrapper: ReturnType<typeof mountEditor>['wrapper']) {
  return wrapper.findAll('input[aria-label="別名 Alias"]')
}

function radios(wrapper: ReturnType<typeof mountEditor>['wrapper']) {
  return wrapper.findAll('input[type="radio"]')
}

function addInput(wrapper: ReturnType<typeof mountEditor>['wrapper']) {
  return wrapper.find('.ae__add input')
}

async function submitAdd(wrapper: ReturnType<typeof mountEditor>['wrapper'], text: string) {
  await addInput(wrapper).setValue(text)
  await wrapper.find('.ae__add').trigger('submit')
}

async function save(wrapper: ReturnType<typeof mountEditor>['wrapper']) {
  await (wrapper.vm as unknown as { save: () => Promise<void> }).save()
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listTypes).mockResolvedValue([])
  vi.mocked(getTypeCounts).mockResolvedValue([])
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
    expect(group.text()).toContain('默')
    expect(group.text()).toContain('↓ 群組')
    expect(group.find('input').exists()).toBe(false)
    expect(group.find('button').exists()).toBe(false)
  })

  it('marks project rows and lets them be renamed and removed', () => {
    const { wrapper } = mountEditor()
    const project = wrapper.findAll('li')[2]
    expect(project.text()).toContain('本專案')
    expect(project.find('input[aria-label="別名 Alias"]').exists()).toBe(true)
    expect(project.find('button').exists()).toBe(true)
    expect(project.find('input[type="radio"]').exists()).toBe(false)
  })

  it('shows a radio only on own rows and checks the primary', () => {
    const { wrapper } = mountEditor()
    expect(radios(wrapper)).toHaveLength(1)
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(true)
  })

  it('uses real buttons with aria-labels for removal', () => {
    const { wrapper } = mountEditor()
    const removes = wrapper.findAll('button.nl-pill__x')
    expect(removes.map((b) => b.attributes('aria-label'))).toEqual([
      '移除別名 Remove 林默',
      '移除別名 Remove 碼頭的外地人',
    ])
  })
})

describe('AliasEditor add', () => {
  it('makes the first alias primary', async () => {
    const { wrapper } = mountEditor([])
    await submitAdd(wrapper, '  船夫  ')
    const row = wrapper.findAll('li')[0]
    expect(textInputs(wrapper)[0].element).toHaveProperty('value', '船夫')
    expect(row.text()).toContain('主要 Primary')
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(true)
  })

  it('adds later aliases as non-primary own rows', async () => {
    const { wrapper } = mountEditor()
    await submitAdd(wrapper, '船夫')
    expect(textInputs(wrapper)).toHaveLength(3)
    expect(radios(wrapper)).toHaveLength(2)
    expect((radios(wrapper)[1].element as HTMLInputElement).checked).toBe(false)
  })

  it('rejects empty text', async () => {
    const { wrapper } = mountEditor()
    await submitAdd(wrapper, '   ')
    expect(wrapper.text()).toContain('別名不可為空')
    expect(wrapper.findAll('li')).toHaveLength(3)
  })

  it('rejects a duplicate of any existing alias', async () => {
    const { wrapper } = mountEditor()
    await submitAdd(wrapper, '默')
    expect(wrapper.text()).toContain('別名重複')
    expect(wrapper.findAll('li')).toHaveLength(3)
  })
})

describe('AliasEditor rename and primary', () => {
  it('renames an own alias in place and marks the editor dirty', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    expect(wrapper.text()).toContain('未儲存 Unsaved')
  })

  it('shows an inline error for a rename that duplicates another alias', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[1].setValue('林默')
    expect(wrapper.text()).toContain('別名重複')
    expect(textInputs(wrapper)[1].attributes('aria-invalid')).toBe('true')
  })

  it('moves the primary when another own radio is chosen', async () => {
    const { wrapper } = mountEditor([
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'a2', text: '船夫', isPrimary: false, key: null, origin: 'own' },
    ])
    await radios(wrapper)[1].setValue(true)
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(false)
    expect((radios(wrapper)[1].element as HTMLInputElement).checked).toBe(true)
  })

  it('promotes the first own alias when the primary is removed', async () => {
    const { wrapper } = mountEditor([
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'a2', text: '船夫', isPrimary: false, key: null, origin: 'own' },
    ])
    await wrapper.findAll('button.nl-pill__x')[0].trigger('click')
    expect(wrapper.findAll('li')).toHaveLength(1)
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(true)
  })

  it('removes a project alias without touching the primary', async () => {
    const { wrapper } = mountEditor()
    await wrapper.findAll('li')[2].find('button').trigger('click')
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect((radios(wrapper)[0].element as HTMLInputElement).checked).toBe(true)
  })

  it('reports an error and blocks save when no primary remains', async () => {
    const { wrapper } = mountEditor([
      { id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' },
      { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
    ])
    await wrapper.findAll('button.nl-pill__x')[0].trigger('click')
    expect(wrapper.text()).toContain('請選擇一個主要別名')
    await save(wrapper)
    expect(saveEntry).not.toHaveBeenCalled()
  })
})

describe('AliasEditor dirty tracking', () => {
  it('is clean again when an edit is reverted', async () => {
    const { wrapper, dirty } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    expect(dirty.dirtyIds).toEqual(['aliases:e1'])
    await textInputs(wrapper)[0].setValue('林默')
    expect(dirty.dirtyIds).toEqual([])
    expect(wrapper.text()).not.toContain('未儲存 Unsaved')
  })

  it('reports state changes to the page', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('')
    expect(wrapper.emitted('state')?.at(-1)).toEqual([{ dirty: true, valid: false, saving: false }])
  })
})

describe('AliasEditor save', () => {
  it('sends every alias, group ones unchanged, and rebuilds from the response', async () => {
    const returned: EffectiveAlias[] = [
      { id: 'a1', text: '林默默', isPrimary: true, key: null, origin: 'own' },
      { id: 'g1', text: '默', isPrimary: false, key: null, origin: 'group' },
      { id: 'p1', text: '碼頭的外地人', isPrimary: false, key: null, origin: 'project' },
    ]
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(returned))
    const { wrapper, dirty } = mountEditor()
    await textInputs(wrapper)[0].setValue(' 林默默 ')
    await save(wrapper)

    expect(saveEntry).toHaveBeenCalledWith('e1', {
      values: [],
      aliases: [
        { id: 'a1', text: '林默默', isPrimary: true },
        { id: 'g1', text: '默', isPrimary: false },
        { id: 'p1', text: '碼頭的外地人', isPrimary: false },
      ],
    })
    expect(wrapper.emitted('saved')?.[0]).toEqual([returned])
    expect(listTypes).toHaveBeenCalledTimes(1)
    expect(dirty.dirtyIds).toEqual([])
    expect(wrapper.text()).not.toContain('未儲存 Unsaved')
  })

  it('sends new aliases with a null id', async () => {
    vi.mocked(saveEntry).mockResolvedValue(savedFrom(aliases))
    const { wrapper } = mountEditor()
    await submitAdd(wrapper, '船夫')
    await save(wrapper)
    const call = vi.mocked(saveEntry).mock.calls[0][1]
    expect(call.aliases?.at(-1)).toEqual({ id: null, text: '船夫', isPrimary: false })
  })

  it('shows an invalid-code message from the API', async () => {
    vi.mocked(saveEntry).mockRejectedValue({ code: 'invalid', message: '別名格式錯誤' })
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await save(wrapper)
    expect(wrapper.find('[role="alert"]').text()).toBe('別名格式錯誤')
  })

  it('shows a generic message for other API errors and stays dirty', async () => {
    vi.mocked(saveEntry).mockRejectedValue({ code: 'sqlite', message: 'db locked' })
    const { wrapper, dirty } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    await save(wrapper)
    expect(wrapper.find('[role="alert"]').text()).toBe('操作失敗，請再試一次')
    expect(dirty.dirtyIds).toEqual(['aliases:e1'])
  })

  it('does not call the API while the draft is invalid', async () => {
    const { wrapper } = mountEditor()
    await textInputs(wrapper)[0].setValue('')
    await save(wrapper)
    expect(saveEntry).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })

  it('throws from the guard save when the save fails', async () => {
    vi.mocked(saveEntry).mockRejectedValue({ code: 'sqlite', message: 'db locked' })
    const { wrapper, dirty } = mountEditor()
    await textInputs(wrapper)[0].setValue('林默默')
    const entry = dirty.sources.get('aliases:e1')
    await expect(entry?.save()).rejects.toThrow()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })
})
