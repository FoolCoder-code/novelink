import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import UiTabLinks from './UiTabLinks.vue'

const links = [
  { id: 'a', to: '/a', label: '資料' },
  { id: 'b', to: '/b', label: '關係' },
]

async function mountLinks(current: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p*', component: { template: '<i />' } }] })
  await router.push('/a')
  return mount(UiTabLinks, { props: { links, current, label: '分頁' }, global: { plugins: [router] } })
}

describe('UiTabLinks', () => {
  it('draws one link per tab, in a named navigation', async () => {
    const wrapper = await mountLinks('a')
    expect(wrapper.get('nav').attributes('aria-label')).toBe('分頁')
    expect(wrapper.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([['資料', '/a'], ['關係', '/b']])
  })

  it('marks only the current tab as the current page', async () => {
    const wrapper = await mountLinks('b')
    expect(wrapper.findAll('a').map((a) => a.attributes('aria-current'))).toEqual([undefined, 'page'])
  })
})
