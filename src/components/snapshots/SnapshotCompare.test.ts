import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SnapshotCompare from './SnapshotCompare.vue'

const OPEN = ''
const CLOSE = ''

const OLDER = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'GONE'].join('\n')
const NEWER = ['a1', 'a2', 'a3', 'c1', 'c2', 'c3', 'XYZ'].join('\n')

function mountCompare(older: string, newer: string, mentionLabel = (body: string) => `名:${body}`) {
  return mount(SnapshotCompare, {
    props: { older, newer, olderLabel: '10-18 20:15', newerLabel: '10-18 21:40', mentionLabel },
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('SnapshotCompare', () => {
  it('marks each changed line on both sides with a visible symbol', () => {
    const marks = mountCompare(OLDER, NEWER).findAll('.snap-mk > [aria-hidden="true"]').map((n) => n.text())
    expect(marks).toEqual(['~', '~', '~', '~', '~', '~', '−', '+'])
  })

  it('gives every mark a hidden word for screen readers', () => {
    const words = mountCompare(OLDER, NEWER).findAll('.snap-sr').map((n) => n.text())
    expect(words).toEqual(['修改 Modified', '修改 Modified', '修改 Modified', '修改 Modified', '修改 Modified', '修改 Modified', '刪除 Removed', '新增 Added'])
  })

  it('numbers a hunk by line and counts its changes', () => {
    const header = mountCompare(OLDER, NEWER).get('.snap-hunk')
    expect(header.text()).toContain('第 4–7 行')
    expect(header.text()).toContain('修改 3')
    expect(header.text()).toContain('刪除 1')
    expect(header.text()).toContain('新增 1')
  })

  it('folds a long unchanged run into a details element with its count', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`)
    const w = mountCompare([...lines, 'end'].join('\n'), [...lines, 'END'].join('\n'))
    const fold = w.get('details.snap-fold')
    expect(fold.get('summary').text()).toContain('8 行未變更')
    expect(fold.findAll('.snap-row')).toHaveLength(8)
  })

  it('shows a mention token as one chip inside one changed cell', () => {
    const mention = (id: string) => `${OPEN}e:${id}${CLOSE}`
    const w = mountCompare(`${mention('c1')} went home`, `${mention('c1')} went quietly home`, (body) => `名:${body}`)
    const chips = w.findAll('.mt-token')
    expect(chips).toHaveLength(2)
    expect(chips.map((c) => c.text())).toEqual(['名:e:c1', '名:e:c1'])
  })

  it('keeps a changed mention whole even when it changes', () => {
    const mention = (id: string) => `${OPEN}e:${id}${CLOSE}`
    const w = mountCompare(`${mention('c1')} went home`, `${mention('c2')} went home`)
    const oldChips = w.findAll('.snap-cell:not(.snap-cell--new) .mt-token')
    expect(oldChips.map((c) => c.text())).toEqual(['名:e:c1'])
    expect(w.findAll('.snap-cell--new .mt-token').map((c) => c.text())).toEqual(['名:e:c2'])
  })

  it('renders an empty cell with no text on the side without a counterpart', () => {
    const w = mountCompare('a\nb', 'a\nb\nc')
    const voids = w.findAll('.snap-cell--void')
    expect(voids).toHaveLength(1)
    expect(voids[0].find('.snap-tx').exists()).toBe(false)
    expect(voids[0].find('.snap-ln').exists()).toBe(false)
  })

  it('marks changed characters on both sides of a modified line', () => {
    const w = mountCompare('hello big world', 'hello world!')
    expect(w.findAll('.snap-cell:not(.snap-cell--new) del').map((n) => n.text()).join('')).toContain('big')
    expect(w.findAll('.snap-cell--new ins').map((n) => n.text()).join('')).toContain('!')
  })

  it('scrolls to the next and previous hunk header', async () => {
    const targets: Element[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      targets.push(this)
    })
    const far = Array.from({ length: 12 }, (_, i) => `s${i}`)
    const w = mountCompare(['x', ...far, 'y'].join('\n'), ['X', ...far, 'Y'].join('\n'))
    const headers = w.findAll('.snap-hunk').map((h) => h.element)
    expect(headers).toHaveLength(2)

    await w.get('[aria-label^="下一處變更"]').trigger('click')
    await w.get('[aria-label^="下一處變更"]').trigger('click')
    await w.get('[aria-label^="上一處變更"]').trigger('click')

    expect(targets).toEqual([headers[0], headers[1], headers[0]])
  })

  it('disables the change buttons when nothing changed', () => {
    const w = mountCompare('same', 'same')
    expect(w.findAll('.snap-hunk')).toHaveLength(0)
    expect(w.get('[aria-label^="上一處變更"]').attributes('disabled')).toBeDefined()
    expect(w.get('[aria-label^="下一處變更"]').attributes('disabled')).toBeDefined()
  })

  it('labels both sides and makes the compare area one focusable region', () => {
    const w = mountCompare(OLDER, NEWER)
    const head = w.get('.snap-diff__head').text()
    expect(head).toContain('舊')
    expect(head).toContain('10-18 20:15')
    expect(head).toContain('新')
    expect(head).toContain('10-18 21:40')
    const region = w.get('[role="region"]')
    expect(region.attributes('tabindex')).toBe('0')
    expect(region.attributes('aria-label')).toContain("版本內容")
  })
})
