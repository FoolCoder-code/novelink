import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { setSetting } from '@/api/registry'
import AutosaveSettings from './AutosaveSettings.vue'

vi.mock('@/api/registry')

it('can be turned off', async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const w = mount(AutosaveSettings, { global: { plugins: [pinia] } })
  const select = w.get('select')
  expect(select.findAll('option').map((o) => o.text().split(' ')[0])).toEqual(['關閉', '停止輸入後立即儲存', '每', '每', '每', '每'])
  expect(select.element.selectedIndex).toBe(1)
  select.element.selectedIndex = 0
  await select.trigger('change')
  await flushPromises()
  expect(setSetting).toHaveBeenCalledWith('editorAutosaveSeconds', '"off"')
})
