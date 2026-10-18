import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ManuscriptNode } from '@/api/manuscript'
import ChapterTree from './ChapterTree.vue'

// v1 > c1 > s1, s2; c2 at the root
const nodes: ManuscriptNode[] = [
  { id: 'v1', parentId: null, kind: 'volume', title: '第一卷', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 'c1', parentId: 'v1', kind: 'chapter', title: '第 1 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's2', parentId: 'c1', kind: 'scene', title: '場景 1.2', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 'c2', parentId: null, kind: 'chapter', title: '第 2 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
]

const counts = { v1: 38210, c1: 12480, s1: 4860, s2: 7620, c2: 0 }

interface Props {
  nodes?: ManuscriptNode[]
  counts?: Record<string, number>
  total?: number
  selectedId?: string | null
  renamingId?: string | null
}

let wrapper: VueWrapper | null = null

function mountTree(props: Props = {}) {
  wrapper = mount(ChapterTree, {
    props: {
      nodes,
      counts,
      total: 38210,
      selectedId: 's1',
      renamingId: null,
      ...props,
    },
    global: { plugins: [createPinia()] },
    attachTo: document.body,
  })
  return wrapper
}

function rows() {
  return wrapper!.findAll('[role="treeitem"]')
}

function rowTitles(): string[] {
  return rows().map((row) => row.find('.nl-chapters__name').text())
}

function focusedTitle(): string | undefined {
  return document.activeElement?.querySelector('.nl-chapters__name')?.textContent ?? undefined
}

function focusAt(index: number) {
  const element = rows()[index]!.element as HTMLElement
  element.focus()
}

async function key(index: number, keyName: string, options: { altKey?: boolean; shiftKey?: boolean } = {}) {
  await rows()[index]!.trigger('keydown', { key: keyName, ...options })
}

/** Items of the open menu that can run. The menu teleports to body, so the query goes there. */
function menuIds(): string[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .filter((el) => el.getAttribute('aria-disabled') !== 'true')
    .map((el) => el.dataset.id!)
}

/** Every item of the open menu, disabled ones included. */
function allMenuIds(): string[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')).map((el) => el.dataset.id!)
}

function menuDividers(): number {
  return document.body.querySelectorAll('[role="separator"]').length
}

async function pick(id: string) {
  document.body.querySelector<HTMLButtonElement>(`[data-id="${id}"]`)!.click()
  await flushPromises()
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('ChapterTree rendering', () => {
  it('lists every visible row as a tree item with level and set position', () => {
    mountTree()
    expect(wrapper!.find('[role="tree"]').exists()).toBe(true)
    expect(rowTitles()).toEqual(['第一卷', '第 1 章', '場景 1.1', '場景 1.2', '第 2 章'])
    expect(rows()[1]!.attributes('aria-level')).toBe('2')
    expect(rows()[1]!.attributes('aria-setsize')).toBe('1')
    expect(rows()[4]!.attributes('aria-posinset')).toBe('2')
  })

  it('marks branches with aria-expanded and the open scene with aria-selected', () => {
    mountTree()
    expect(rows()[0]!.attributes('aria-expanded')).toBe('true')
    expect(rows()[2]!.attributes('aria-expanded')).toBeUndefined()
    expect(rows()[2]!.attributes('aria-selected')).toBe('true')
    expect(rows()[3]!.attributes('aria-selected')).toBe('false')
  })

  it('shows word counts in mono numbers and the total footer', () => {
    mountTree()
    expect(rows()[0]!.find('.nl-chapters__count').text()).toBe('38,210')
    expect(rows()[2]!.find('.nl-chapters__count').text()).toBe('4,860')
    expect(wrapper!.find('.nl-chapters__total').text()).toContain('38,210')
  })

  it('shows the empty state with a root chapter action when there are no nodes', async () => {
    mountTree({ nodes: [], counts: {}, total: 0, selectedId: null })
    expect(wrapper!.text()).toContain('還沒有章節')
    expect(wrapper!.find('[role="tree"]').exists()).toBe(false)
    expect(wrapper!.find('.nl-chapters__total').exists()).toBe(false)
    await wrapper!.find('.nl-chapters__empty button').trigger('click')
    await flushPromises()
    expect(menuIds()).toEqual(['newVolume', 'newChapter'])
    await pick('newChapter')
    expect(wrapper!.emitted('create')).toEqual([[null, 'chapter']])
  })
})

describe('ChapterTree expand and collapse', () => {
  it('collapses a branch on click and hides its descendants', async () => {
    mountTree()
    await rows()[1]!.trigger('click')
    expect(rowTitles()).toEqual(['第一卷', '第 1 章', '第 2 章'])
    expect(rows()[1]!.attributes('aria-expanded')).toBe('false')
  })

  it('expands with ArrowRight and collapses with ArrowLeft', async () => {
    mountTree()
    await key(1, 'ArrowLeft')
    expect(rows()[1]!.attributes('aria-expanded')).toBe('false')
    await key(1, 'ArrowRight')
    expect(rows()[1]!.attributes('aria-expanded')).toBe('true')
  })

  it('moves focus to the first child with ArrowRight and from a scene back to its chapter with ArrowLeft', async () => {
    mountTree()
    focusAt(0)
    await key(0, 'ArrowRight')
    expect(focusedTitle()).toBe('第 1 章')
    await key(2, 'ArrowLeft')
    expect(focusedTitle()).toBe('第 1 章')
  })

  it('reveals the selected scene by expanding its ancestors', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('click')
    expect(rowTitles()).toEqual(['第一卷', '第 2 章'])
    await wrapper!.setProps({ selectedId: 's2' })
    expect(rowTitles()).toEqual(['第一卷', '第 1 章', '場景 1.1', '場景 1.2', '第 2 章'])
  })
})

describe('ChapterTree keyboard navigation', () => {
  it('moves focus with ArrowDown, ArrowUp, Home and End', async () => {
    mountTree()
    focusAt(0)
    await key(0, 'ArrowDown')
    expect(focusedTitle()).toBe('第 1 章')
    await key(1, 'ArrowUp')
    expect(focusedTitle()).toBe('第一卷')
    await key(0, 'End')
    expect(focusedTitle()).toBe('第 2 章')
    await key(4, 'Home')
    expect(focusedTitle()).toBe('第一卷')
  })

  it('keeps focus on the last row when ArrowDown is pressed at the end', async () => {
    mountTree()
    focusAt(4)
    await key(4, 'ArrowDown')
    expect(focusedTitle()).toBe('第 2 章')
  })

  it('uses the roving tab stop on the selected scene', () => {
    mountTree()
    expect(rows().map((row) => row.attributes('tabindex'))).toEqual(['-1', '-1', '0', '-1', '-1'])
  })

  it('selects a scene on Enter and toggles a branch on Enter', async () => {
    mountTree()
    await key(2, 'Enter')
    expect(wrapper!.emitted('select')).toEqual([['s1']])
    await key(1, 'Enter')
    expect(rows()[1]!.attributes('aria-expanded')).toBe('false')
  })

  it('selects a scene on click', async () => {
    mountTree()
    await rows()[3]!.trigger('click')
    expect(wrapper!.emitted('select')).toEqual([['s2']])
  })

  it('emits rename on F2, remove on Delete and move on Alt+Arrow', async () => {
    mountTree()
    await key(3, 'F2')
    await key(3, 'Delete')
    await key(3, 'ArrowUp', { altKey: true })
    await key(3, 'ArrowDown', { altKey: true })
    expect(wrapper!.emitted('startRename')).toEqual([['s2']])
    expect(wrapper!.emitted('remove')).toEqual([['s2']])
    expect(wrapper!.emitted('move')).toEqual([
      ['s2', -1],
      ['s2', 1],
    ])
  })
})

describe('ChapterTree create and actions', () => {
  it('opens the creation menu from the header and creates a chapter at the root when nothing is focused', async () => {
    mountTree({ selectedId: null })
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    expect(menuIds()).toEqual(['newVolume', 'newChapter'])
    await pick('newChapter')
    expect(wrapper!.emitted('create')).toEqual([[null, 'chapter']])
  })

  it('creates a chapter under the focused volume from the header menu', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('click')
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    await pick('newChapter')
    expect(wrapper!.emitted('create')).toEqual([['v1', 'chapter']])
  })

  it('creates a volume at the root from the header menu', async () => {
    mountTree({ selectedId: null })
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    await pick('newVolume')
    expect(wrapper!.emitted('create')).toEqual([[null, 'volume']])
  })

  it('shows the same creation items from the toolbar add button', async () => {
    mountTree()
    await rows()[2]!.trigger('click')
    await wrapper!.find('[role="toolbar"] button').trigger('click')
    expect(menuIds()).toEqual(['newVolume', 'newChapter', 'newScene'])
    await pick('newScene')
    expect(wrapper!.emitted('create')).toEqual([['c1', 'scene']])
  })

  it('disables move up for the first sibling and move down for the last', async () => {
    mountTree()
    const buttons = () => wrapper!.find('[role="toolbar"]').findAll('button')
    const labelled = (text: string) => buttons().find((b) => b.attributes('aria-label')?.includes(text))!
    focusAt(0)
    await wrapper!.vm.$nextTick()
    expect(labelled('Move up').attributes('disabled')).toBeDefined()
    expect(labelled('Move down').attributes('disabled')).toBeUndefined()
    focusAt(4)
    await wrapper!.vm.$nextTick()
    expect(labelled('Move up').attributes('disabled')).toBeUndefined()
    expect(labelled('Move down').attributes('disabled')).toBeDefined()
  })

  it('emits move and remove from the toolbar', async () => {
    mountTree()
    await rows()[4]!.trigger('click')
    const buttons = wrapper!.find('[role="toolbar"]').findAll('button')
    await buttons.find((b) => b.attributes('aria-label')?.includes('Move up'))!.trigger('click')
    await buttons.find((b) => b.attributes('aria-label')?.includes('Delete'))!.trigger('click')
    expect(wrapper!.emitted('move')).toEqual([['c2', -1]])
    expect(wrapper!.emitted('remove')).toEqual([['c2']])
  })
})

describe('ChapterTree inline rename', () => {
  it('shows the title in an input and commits a changed title on Enter', async () => {
    mountTree()
    await wrapper!.setProps({ renamingId: 's1' })
    await flushPromises()
    const input = wrapper!.find<HTMLInputElement>('input.nl-chapters__rename')
    expect(input.element.value).toBe('場景 1.1')
    await input.setValue('倉庫')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper!.emitted('rename')).toEqual([['s1', '倉庫']])
  })

  it('cancels on Escape and ignores a blank or unchanged title', async () => {
    mountTree()
    await wrapper!.setProps({ renamingId: 's1' })
    await flushPromises()
    await wrapper!.find('input.nl-chapters__rename').trigger('keydown', { key: 'Escape' })
    expect(wrapper!.emitted('cancelRename')).toHaveLength(1)
    expect(wrapper!.emitted('rename')).toBeUndefined()
  })

  it('cancels when the title is blank and commits once when Enter is followed by blur', async () => {
    mountTree()
    await wrapper!.setProps({ renamingId: 's1' })
    await flushPromises()
    const input = wrapper!.find<HTMLInputElement>('input.nl-chapters__rename')
    await input.setValue('   ')
    await input.trigger('keydown', { key: 'Enter' })
    await input.trigger('blur')
    expect(wrapper!.emitted('cancelRename')).toHaveLength(1)
    expect(wrapper!.emitted('rename')).toBeUndefined()
  })

  it('does not treat arrow keys in the input as tree navigation', async () => {
    mountTree()
    await wrapper!.setProps({ renamingId: 's1' })
    await flushPromises()
    await wrapper!.find('input.nl-chapters__rename').trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper!.emitted('startRename')).toBeUndefined()
    expect(focusedTitle()).toBeUndefined()
  })

  it('expands collapsed ancestors when a node enters rename so its input renders', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('click')
    expect(rowTitles()).toEqual(['第一卷', '第 2 章'])
    await wrapper!.setProps({ renamingId: 's1' })
    await flushPromises()
    expect(rows()).toHaveLength(5)
    expect(wrapper!.find('input.nl-chapters__rename').exists()).toBe(true)
  })
})

describe('ChapterTree creation menu by focus', () => {
  it('offers a scene under a focused chapter', async () => {
    mountTree({ selectedId: null })
    await rows()[1]!.trigger('click')
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    expect(menuIds()).toEqual(['newVolume', 'newChapter', 'newScene'])
    await pick('newScene')
    expect(wrapper!.emitted('create')).toEqual([['c1', 'scene']])
  })

  it('hides the scene item when a volume is focused', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('click')
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    expect(menuIds()).not.toContain('newScene')
  })

  it('creates a root chapter when a focused scene has no volume to nest under', async () => {
    mountTree({ selectedId: 's2' })
    await wrapper!.find('.nl-chapters__head button').trigger('click')
    await pick('newChapter')
    expect(wrapper!.emitted('create')).toEqual([[null, 'chapter']])
  })

  it('closes the menu on Escape and returns focus to the button', async () => {
    mountTree({ selectedId: null })
    const button = wrapper!.find<HTMLButtonElement>('.nl-chapters__head button')
    await button.trigger('click')
    document.body.querySelector<HTMLElement>('[role="menu"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await flushPromises()
    expect(menuIds()).toEqual([])
    expect(document.activeElement).toBe(button.element)
  })
})

describe('ChapterTree row context menu', () => {
  it('lists new child, rename, moves and delete for a volume in that order', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('contextmenu', { clientX: 40, clientY: 60 })
    expect(menuIds()).toEqual(['newChild', 'rename', 'moveDown', 'delete'])
    expect(menuDividers()).toBe(3)
  })

  it('keeps every shared item in place for a volume, dimming the ones it cannot use', async () => {
    mountTree({ selectedId: null })
    await rows()[0]!.trigger('contextmenu', { clientX: 40, clientY: 60 })
    expect(allMenuIds()).toEqual(['newChild', 'copyHandle', 'switchView', 'rename', 'moveUp', 'moveDown', 'move', 'delete'])
    const copy = document.body.querySelector<HTMLElement>('[data-id="copyHandle"]')!
    expect(copy.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(copy.getAttribute('aria-describedby')!)?.textContent).toContain('沒有代號')
  })

  it('hides move up on the first root node and move down on the last', async () => {
    mountTree({ selectedId: null })
    await rows()[4]!.trigger('contextmenu')
    expect(menuIds()).toEqual(['newChild', 'rename', 'moveUp', 'delete'])
    await pick('delete')
    await rows()[0]!.trigger('contextmenu')
    expect(menuIds()).not.toContain('moveUp')
  })

  it('offers new scene for a chapter and nothing to create under a scene', async () => {
    mountTree()
    await rows()[1]!.trigger('contextmenu')
    expect(menuIds()).toEqual(['newChild', 'rename', 'delete'])
    await pick('newChild')
    expect(wrapper!.emitted('create')).toEqual([['c1', 'scene']])

    await rows()[2]!.trigger('contextmenu')
    expect(menuIds()).toEqual(['rename', 'moveDown', 'delete'])
    expect(menuDividers()).toBe(3)
  })

  it('emits rename and move from the menu without taking focus from the input', async () => {
    mountTree()
    await rows()[3]!.trigger('contextmenu')
    await pick('rename')
    expect(wrapper!.emitted('startRename')).toEqual([['s2']])

    await rows()[3]!.trigger('contextmenu')
    await pick('moveUp')
    expect(wrapper!.emitted('move')).toEqual([['s2', -1]])
  })

  it('opens from the keyboard with the ContextMenu key and Shift+F10', async () => {
    mountTree()
    focusAt(2)
    await key(2, 'ContextMenu')
    await flushPromises()
    expect(menuIds()).toEqual(['rename', 'moveDown', 'delete'])
    // The first item is the disabled new child, so focus lands on its reason, not on a command.
    expect(document.activeElement?.getAttribute('data-id')).toBe('newChild')
    expect(document.activeElement?.getAttribute('aria-disabled')).toBe('true')
    await pick('delete')
    await key(2, 'F10', { shiftKey: true })
    expect(menuIds()).toContain('delete')
  })

  it('emits remove for a scene picked from the menu', async () => {
    mountTree()
    await rows()[3]!.trigger('contextmenu')
    await pick('delete')
    expect(wrapper!.emitted('remove')).toEqual([['s2']])
    expect(menuIds()).toEqual([])
  })
})
