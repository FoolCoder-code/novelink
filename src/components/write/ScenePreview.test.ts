import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getManuscriptTree, type ManuscriptNode } from '@/api/manuscript'
import { resolveMentionIds, resolveMentions, type SlotValue } from '@/api/mention'
import { listDerivedAliases } from '@/api/timeline'
import { useToastStore } from '@/stores/toast'
import { encodeBody } from '@/utils/manuscriptText'
import ScenePreview from './ScenePreview.vue'

vi.mock('@/api/manuscript')
vi.mock('@/api/mention', () => ({ resolveMentionIds: vi.fn(), resolveMentions: vi.fn() }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(async () => []) }))

const O = ''
const C = ''
const T = (body: string) => `${O}${body}${C}`

const tree: ManuscriptNode[] = [
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: encodeBody('雨從黃昏\n\n夜深了'), wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 'm1', parentId: 'c1', kind: 'scene', title: '提及', bodyJson: encodeBody(`雨${T('e:e1')}走${T('a:e1:v1')}`), wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 'broken', parentId: 'c1', kind: 'scene', title: '壞掉', bodyJson: encodeBody(`看${T('e:gone')}`), wordCount: 0, wordCountAll: 0, sort: 2 },
  { id: 'legacy', parentId: 'c1', kind: 'scene', title: '舊場景', bodyJson: '{"text":"舊格式"}', wordCount: 0, wordCountAll: 0, sort: 3 },
  { id: 'lit', parentId: 'c1', kind: 'scene', title: '字面', bodyJson: encodeBody('看{{nobody}} 與{{hero}}'), wordCount: 0, wordCountAll: 0, sort: 6 },
  { id: 'empty', parentId: 'c1', kind: 'scene', title: '空', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 4 },
  {
    id: 'slots',
    parentId: 'c1',
    kind: 'scene',
    title: '欄位',
    bodyJson: encodeBody(['s:e1:age', 's:e1:title', 's:e1:side', 's:e1:born', 's:e1:bio', 's:gone:age', 's:e1:nope'].map(T).join('/')),
    wordCount: 0,
    wordCountAll: 0,
    sort: 7,
  },
  { id: 'unknown', parentId: 'c1', kind: 'scene', title: '壞格式', bodyJson: '{"v":9,"text":"未知"}', wordCount: 0, wordCountAll: 0, sort: 5 },
]

const GONE_ENTRY = '〔已刪除條目〕 〔Entry removed〕'
const GONE_FIELD = '〔已刪除欄位〕 〔Field removed〕'
/** Fields of e1, one of each covered kind, plus an empty one and a long text, which is not shown yet. */
const SLOTS: Record<string, SlotValue> = {
  age: { name: '年齡', kind: 'NUMBER', optionsJson: '{"unit":"歲"}', valueJson: '17' },
  title: { name: '稱號', kind: 'TEXT', optionsJson: null, valueJson: '""' },
  side: { name: '陣營', kind: 'SELECT', optionsJson: '{"choices":[{"id":"c1","label":"正派"}]}', valueJson: '"c1"' },
  born: { name: '生日', kind: 'DATE', optionsJson: null, valueJson: '{"year":417,"month":null,"day":null}' },
  bio: { name: '簡介', kind: 'LONG_TEXT', optionsJson: null, valueJson: '"很長"' },
}

let wrapper: VueWrapper | null = null

async function mountPreview(sceneId = 's1', title = '場景 1.1') {
  const pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(ScenePreview, {
    props: { sceneId, title },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** Resolves mentions after the resolution delay, the way the editor does. */
async function settleMentions() {
  await new Promise((resolve) => setTimeout(resolve, 250))
  await flushPromises()
}

function paragraphs() {
  return wrapper!.findAll('.nl-preview__line').map((line) => line.text())
}

beforeEach(() => {
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(resolveMentionIds).mockImplementation(async (refs) =>
    refs.map((ref) =>
      ref.entryId === 'gone'
        ? { status: 'entryMissing', displayText: null, handle: null, name: null, typeId: null, entryId: 'gone', literal: null, slot: null }
        : ref.slotId
          ? {
              ...(SLOTS[ref.slotId] ? { status: 'ok', slot: SLOTS[ref.slotId]!, literal: `{{hero.${SLOTS[ref.slotId]!.name}}}` } : { status: 'slotMissing', slot: null, literal: null }),
              displayText: null,
              handle: 'hero',
              name: '林默',
              typeId: 't1',
              entryId: ref.entryId,
            }
        : {
            status: 'ok',
            displayText: ref.aliasValueId ? '師父' : '林默',
            handle: 'hero',
            name: '林默',
            typeId: 't1',
            entryId: ref.entryId,
            literal: null,
            slot: null,
          },
    ),
  )
  vi.mocked(resolveMentions).mockImplementation(async (texts) =>
    texts.map((text) =>
      text.includes('nobody')
        ? ({ status: 'unresolved', reason: { code: 'unknownHandle' } } as const)
        : ({ status: 'resolved', entryId: 'e1', display: '林默', kind: { type: 'name' } } as const),
    ),
  )
  vi.mocked(listDerivedAliases).mockResolvedValue([])
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('ScenePreview text', () => {
  it('renders the scene title and one paragraph per stored line', async () => {
    await mountPreview('s1')
    expect(wrapper!.find('h1').text()).toBe('場景 1.1')
    expect(paragraphs()).toEqual(['雨從黃昏', '', '夜深了'])
  })

  it('renders read-only text with no editable field', async () => {
    await mountPreview('s1')
    expect(wrapper!.find('textarea').exists()).toBe(false)
    expect(wrapper!.find('[contenteditable]').exists()).toBe(false)
  })

  it('marks an unresolved literal as broken and leaves a resolved one plain', async () => {
    await mountPreview('lit', '字面')
    await settleMentions()
    expect(wrapper!.findAll('.is-missing').map((s) => s.text())).toEqual(['{{nobody}}'])
    expect(paragraphs()).toEqual(['看{{nobody}} 與{{hero}}'])
  })

  it('renders a mention as its resolved name in the mention style', async () => {
    await mountPreview('m1')
    await settleMentions()
    const mention = wrapper!.find('button.mt-token')
    expect(mention.text()).toBe('林默')
    expect(mention.attributes('type')).toBe('button')
    expect(wrapper!.text()).not.toContain('@')
    expect(wrapper!.text()).toContain('雨林默')
  })

  it('marks a removed entry as broken and does not make it clickable', async () => {
    await mountPreview('broken')
    await settleMentions()
    const broken = wrapper!.find('.mt-token.is-missing')
    expect(broken.exists()).toBe(true)
    expect(broken.element.tagName).toBe('SPAN')
    expect(wrapper!.find('button.mt-token').exists()).toBe(false)
  })
})

describe('ScenePreview slot links', () => {
  it('shows each field value, an empty field by its name muted, and gone or uncovered fields as broken', async () => {
    await mountPreview('slots', '欄位')
    await settleMentions()
    expect(paragraphs()).toEqual([`17 歲/稱號/正派/Y417/簡介/${GONE_ENTRY}/${GONE_FIELD}`])
    expect(wrapper!.findAll('.mt-token.is-empty').map((s) => s.text())).toEqual(['稱號'])
    expect(wrapper!.findAll('.mt-token.is-missing').map((s) => s.text())).toEqual(['簡介', GONE_ENTRY, GONE_FIELD])
    expect(wrapper!.find('button.mt-token').exists()).toBe(false)
  })
})

describe('ScenePreview mention card', () => {
  it('opens a read-only card with the entry and the aliases, and marks the one used here', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue([
      {
        key: 'k',
        relationId: 'r',
        side: 'source',
        otherEntryId: 'e2',
        otherHandle: 'master',
        head: '師徒',
        values: [
          { id: 'v1', text: '師父' },
          { id: 'v2', text: '老師' },
        ],
        valueIds: ['v1', 'v2'], aliasesEnabled: true,
      },
    ] as never)
    await mountPreview('m1')
    await settleMentions()
    await wrapper!.findAll('button.mt-token')[1]!.trigger('click')
    await flushPromises()

    const card = wrapper!.find('[role="dialog"]')
    expect(card.exists()).toBe(true)
    expect(card.find('.nl-preview__close').exists()).toBe(true)
    const options = card.findAll('li')
    expect(options.map((option) => option.find('span').text())).toEqual(expect.arrayContaining(['林默', '師父', '老師']))
    expect(wrapper!.find('li[aria-current="true"]').text()).toContain('師父')
    expect(wrapper!.find('input').exists()).toBe(false)
    expect(listDerivedAliases).toHaveBeenCalledWith('e1')
  })

  it('is keyboard reachable because the mention is a button, and closes with Escape', async () => {
    await mountPreview('m1')
    await settleMentions()
    const mention = wrapper!.find<HTMLButtonElement>('button.mt-token')
    expect(mention.element.tagName).toBe('BUTTON')
    mention.element.focus()
    mention.element.click()
    await flushPromises()
    expect(wrapper!.find('[role="dialog"]').exists()).toBe(true)
    await wrapper!.find('[role="dialog"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper!.find('[role="dialog"]').exists()).toBe(false)
  })

  it('closes the card from its close button', async () => {
    await mountPreview('m1')
    await settleMentions()
    await wrapper!.find('button.mt-token').trigger('click')
    await flushPromises()
    await wrapper!.find('.nl-preview__close').trigger('click')
    expect(wrapper!.find('[role="dialog"]').exists()).toBe(false)
  })
})

describe('ScenePreview body reading', () => {
  it('reads the legacy text body', async () => {
    await mountPreview('legacy')
    expect(paragraphs()).toEqual(['舊格式'])
  })

  it('shows an empty page for a scene with no body', async () => {
    await mountPreview('empty')
    expect(paragraphs()).toEqual([])
    expect(useToastStore().current).toBeNull()
  })

  it('shows an empty page and one status message for an undecodable body', async () => {
    await mountPreview('unknown')
    expect(paragraphs()).toEqual([])
    expect(useToastStore().current?.text).toContain('無法讀取此場景的內容')
  })

  it('reloads the text when the scene changes', async () => {
    await mountPreview('s1')
    expect(paragraphs()).toHaveLength(3)
    await wrapper!.setProps({ sceneId: 'legacy', title: '舊場景' })
    await flushPromises()
    expect(paragraphs()).toEqual(['舊格式'])
  })
})
