import { onUnmounted, watchEffect, type Ref } from 'vue'
import { useInspectorStore } from '@/stores/inspector'

/** Shows the page's right panel while hasContent is true. close runs when the user dismisses it. */
export function useInspectorPanel(hasContent: Ref<boolean>, close: () => void) {
  const inspector = useInspectorStore()
  watchEffect(() => inspector.report(hasContent.value, close))
  onUnmounted(() => inspector.report(false, () => {}))
}
