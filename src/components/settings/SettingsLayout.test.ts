import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import SettingsCard from './SettingsCard.vue'
import SettingsLayout from './SettingsLayout.vue'
import { tipText } from '@/bodyPopups'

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
    props: { navTitle: 'Project settings', title: 'Project settings · Calendar', items, current: 'calendar' },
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
  it('renders the page title, the actions slot and the body', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('h1').text()).toBe('Project settings · Calendar')
    expect(wrapper.find('.nl-settings-layout__actions .nl-btn--primary').text()).toBe('Save')
    expect(wrapper.find('main .body').exists()).toBe(true)
  })

  it('lists only the given sections in the sub-nav', async () => {
    const wrapper = await mountLayout([
      { id: 'calendar', to: '/settings/project', label: 'Calendar' },
    ])
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.text())).toEqual(['Calendar'])
  })

  it('marks the current section as the current page', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('.nl-settings-layout__nav a').attributes('aria-current')).toBe('page')
  })

  it('links the nav title and global settings in the footer', async () => {
    const wrapper = await mountLayout()
    expect(wrapper.find('.nl-settings-layout__nav-title').text()).toBe('Project settings')
    expect(wrapper.find('.nl-settings-layout__foot a').attributes('href')).toBe('/settings/global')
    expect(wrapper.find('.nl-settings-layout__foot').text()).toContain('Global settings')
  })
})

describe('SettingsCard', () => {
  it('shows the title, an optional explanation behind an icon and the body, labelled by its heading', () => {
    const wrapper = mount(SettingsCard, {
      props: { title: 'Calendar', info: 'Units and months', headingId: 'cal-title' },
      slots: { default: '<span class="inner">Inside</span>' },
    })
    expect(wrapper.attributes('aria-labelledby')).toBe('cal-title')
    expect(wrapper.find('h2').attributes('id')).toBe('cal-title')
    expect(wrapper.find('h2').text()).toBe('Calendar')
    expect(tipText(wrapper.get('.info-tip button'))).toBe('Units and months')
    expect(wrapper.find('.info-tip button').attributes('aria-describedby')).toBe('cal-title-info')
    expect(wrapper.find('.inner').exists()).toBe(true)
  })

  it('has no icon when there is nothing to explain', () => {
    const wrapper = mount(SettingsCard, { props: { title: 'Danger', headingId: 'd' } })
    expect(wrapper.find('.info-tip').exists()).toBe(false)
  })
})
