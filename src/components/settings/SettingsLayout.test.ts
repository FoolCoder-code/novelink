import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import SettingsLayout from './SettingsLayout.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/project', component: { template: '<div />' } },
      { path: '/settings/global', component: { template: '<div />' } },
    ],
  })
}

async function mountLayout(items = [{ id: 'calendar', to: '/settings/project', label: 'Calendar' }]) {
  const router = makeRouter()
  await router.push('/settings/project')
  const wrapper = mount(SettingsLayout, {
    props: { navTitle: 'Project settings', title: 'Project settings · Calendar', items },
    slots: {
      actions: '<button type="button" class="nl-btn nl-btn--primary">Save</button>',
      default: '<p class="body">Body</p>',
    },
    global: { plugins: [router] },
  })
  await flushPromises()
  return wrapper
}

describe('SettingsLayout', () => {
  it('is built on the shared side frame', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('[data-ui="side-frame"]').exists()).toBe(true)
  })

  it('renders the page title, the actions slot and the body', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('h1').text()).toBe('Project settings · Calendar')
    expect(wrapper.find('[data-ui="side-frame-actions"] .nl-btn--primary').text()).toBe('Save')
    expect(wrapper.find('main .body').exists()).toBe(true)
  })

  it('lists only the given sections in the sub-nav', async () => {
    const wrapper = await mountLayout([
      { id: 'calendar', to: '/settings/project', label: 'Calendar' },
    ])
    const links = wrapper.findAll('[data-ui="side-frame-nav"] > [data-ui="side-links"] a')
    expect(links.map((link) => link.text())).toEqual(['Calendar'])
  })

  it('marks the current section as the current page', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('[data-ui="side-frame-nav"] > [data-ui="side-links"] a').attributes('aria-current')).toBe('page')
  })

  it('links the nav title and global settings in the footer', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('[data-ui="side-frame-nav"] h2').text()).toBe('Project settings')
    expect(wrapper.find('[data-ui="side-frame-foot"] a').attributes('href')).toBe('/settings/global')
    expect(wrapper.find('[data-ui="side-frame-foot"]').text()).toContain('Global settings')
  })
})
