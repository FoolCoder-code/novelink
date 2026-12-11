import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import EntityTag from './EntityTag.vue'

describe('EntityTag', () => {
  it('shows shape, text and colour; the text is ink, the colour is only on the mark and border', () => {
    const w = mount(EntityTag, { props: { shape: 'hexagon', color: 'entity-faction', text: '商會' } })
    expect(w.text()).toBe('商會')
    expect(w.find('svg').exists()).toBe(true)
    expect(w.attributes('style')).toContain('--e: var(--entity-faction)')
  })

  it('takes a custom hex colour', () => {
    const w = mount(EntityTag, { props: { color: '#3366aa', text: 'x' } })
    expect(w.attributes('style')).toContain('--e: #3366aa')
  })

  it('shows the alias key beside the text', () => {
    const w = mount(EntityTag, { props: { text: '沈舟', keyText: 'sz' } })
    expect(w.get('.nl-etag__key').text()).toBe('sz')
  })

  it('has a plain form without the shape and a dashed relation form', () => {
    expect(mount(EntityTag, { props: { text: 'a', variant: 'plain' } }).find('svg').exists()).toBe(false)
    const rel = mount(EntityTag, { props: { text: '同伴', variant: 'relation' } })
    expect(rel.classes()).toContain('nl-etag--relation')
    expect(rel.find('svg').exists()).toBe(false)
  })
})
