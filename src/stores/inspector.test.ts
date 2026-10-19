import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useInspectorStore } from './inspector'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('inspector store', () => {
  it('has no content by default', () => {
    expect(useInspectorStore().hasContent).toBe(false)
  })

  it('takes the page content and runs the page close handler', () => {
    const inspector = useInspectorStore()
    const close = vi.fn()
    inspector.report(true, close)
    expect(inspector.hasContent).toBe(true)
    inspector.close()
    expect(close).toHaveBeenCalledOnce()
  })

  it('does nothing on close when the page reported no handler', () => {
    expect(() => useInspectorStore().close()).not.toThrow()
  })
})
