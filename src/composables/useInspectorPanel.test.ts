import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { useInspectorStore } from '@/stores/inspector'
import { useInspectorPanel } from './useInspectorPanel'

let pinia: ReturnType<typeof createPinia>

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
})

function mountWith(hasContent: ReturnType<typeof ref<boolean>>, close: () => void) {
  const Page = defineComponent({
    setup() {
      useInspectorPanel(hasContent, close)
      return () => h('div')
    },
  })
  return mount(Page, { global: { plugins: [pinia] } })
}

describe('useInspectorPanel', () => {
  it('reports the page content while mounted', async () => {
    const hasContent = ref(false)
    mountWith(hasContent, vi.fn())
    const inspector = useInspectorStore()
    expect(inspector.hasContent).toBe(false)
    hasContent.value = true
    await nextTick()
    expect(inspector.hasContent).toBe(true)
  })

  it('closes through the page handler', () => {
    const close = vi.fn()
    mountWith(ref(true), close)
    useInspectorStore().close()
    expect(close).toHaveBeenCalledOnce()
  })

  it('clears the content when the page unmounts', () => {
    const wrapper = mountWith(ref(true), vi.fn())
    expect(useInspectorStore().hasContent).toBe(true)
    wrapper.unmount()
    expect(useInspectorStore().hasContent).toBe(false)
  })
})
