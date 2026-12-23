import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { createRouter, createWebHashHistory } from 'vue-router'
import type { SessionInfo } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import { useHistorySteps } from './useHistorySteps'

const page = { template: '<p />' }

it('walks the visited pages, and stops where another project was opened', async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({ history: createWebHashHistory(), routes: ['/a', '/b', '/c', '/d'].map((path) => ({ path, component: page })) })
  await router.push('/a')
  let steps!: ReturnType<typeof useHistorySteps>
  mount({ setup: () => ((steps = useHistorySteps()), () => null) }, { global: { plugins: [pinia, router] } })
  const at = () => [router.currentRoute.value.path, steps.canBack.value, steps.canForward.value]
  const step = (go: () => void) => new Promise<void>((done) => { const off = router.afterEach(() => { off(); done() }); go() })
  const session = useSessionStore()
  session.info = { id: 'p1' } as SessionInfo

  await router.push('/b')
  expect(at()).toEqual(['/b', true, false])
  await step(steps.back)
  expect(at().slice(0, 1).concat(at()[2]!)).toEqual(['/a', true])
  await step(steps.forward)
  expect(at()).toEqual(['/b', true, false])

  session.info = { id: 'p2' } as SessionInfo
  await router.push('/c')
  expect(at()).toEqual(['/c', false, false])
  await router.push('/d')
  expect(at()).toEqual(['/d', true, false])
})
