import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { RelationAlias } from '@/api/timeline'
import AliasList from './AliasList.vue'

function alias(id: string, text: string): RelationAlias {
  return { id, relationId: 'r1', text, sort: 0, side: 'target' }
}

const values = [alias('a1', '母'), alias('a2', '養母')]

function mountList(props: Partial<InstanceType<typeof AliasList>['$props']> = {}) {
  return mount(AliasList, {
    props: {
      values,
      expanded: false,
      editable: false,
      listId: 'list-1',
      listLabel: '稱呼',
      mentionOf: (a: RelationAlias) => `@mention-${a.id}`,
      ...props,
    },
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('AliasList', () => {
  it('shows the list with its id and label', () => {
    const list = mountList({ values: [alias('a1', '母')] })
    expect(list.find('ul').attributes('id')).toBe('list-1')
    expect(list.find('ul').attributes('aria-label')).toBe('稱呼')
  })

  it('shows one name and a toggle when there are two or more', () => {
    const list = mountList()
    expect(list.findAll('li.rt__name')).toHaveLength(1)
    const toggle = list.find('button.rt__more')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-controls')).toBe('list-1')
    expect(toggle.text()).toContain('2')
  })

  it('hides the toggle for a single name', () => {
    const list = mountList({ values: [alias('a1', '母')] })
    expect(list.find('button.rt__more').exists()).toBe(false)
    expect(list.findAll('li.rt__name')).toHaveLength(1)
  })

  it('shows every name when expanded and emits toggle on the button', async () => {
    const list = mountList({ expanded: true })
    expect(list.findAll('li.rt__name')).toHaveLength(2)
    expect(list.find('button.rt__more').attributes('aria-expanded')).toBe('true')
    await list.find('button.rt__more').trigger('click')
    expect(list.emitted('toggle')).toHaveLength(1)
  })

  it('renders plain text and no remove control when not editable', () => {
    const list = mountList({ values: [alias('a1', '母')] })
    expect(list.find('span.rt__name-text').text()).toBe('母')
    expect(list.find('input').exists()).toBe(false)
    expect(list.find('button.rt__name-remove').exists()).toBe(false)
  })

  it('copies the mention of a name', async () => {
    const list = mountList({ values: [alias('a1', '母')] })
    const copy = list.find('button[data-ui^="button"]')
    expect(copy.attributes('aria-label')).toContain('@mention-a1')
    await copy.trigger('click')
    expect(list.emitted('copy')).toEqual([['@mention-a1']])
  })

  it('omits the copy control when no mention exists', () => {
    const list = mountList({ values: [alias('a1', '母')], mentionOf: () => null })
    expect(list.find('button[data-ui^="button"]').exists()).toBe(false)
  })

  it('renames through an input on change and emits the alias with the event', async () => {
    const list = mountList({ values: [alias('a1', '母')], editable: true })
    const input = list.find('input.rt__name-input')
    expect((input.element as HTMLInputElement).value).toBe('母')
    expect(input.attributes('aria-label')).toContain('母')
    await input.trigger('change')
    const [[emitted, event]] = list.emitted<[RelationAlias, Event]>('rename')!
    expect(emitted.id).toBe('a1')
    expect(event).toBeInstanceOf(Event)
  })

  it('removes a name from its remove control when editable', async () => {
    const list = mountList({ values: [alias('a1', '母')], editable: true })
    await list.find('button.rt__name-remove').trigger('click')
    expect(list.emitted('remove')).toEqual([[alias('a1', '母')]])
  })
})
