import { onBeforeUnmount, onMounted, ref } from 'vue'

/** Whether the system asks for less motion, kept current. Absent in some test environments (jsdom). */
export function useReducedMotion() {
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  const reduced = ref(query?.matches ?? false)
  const update = () => (reduced.value = query?.matches ?? false)
  onMounted(() => query?.addEventListener('change', update))
  onBeforeUnmount(() => query?.removeEventListener('change', update))
  return reduced
}

/** Why a motion switch does nothing while the system asks for less motion, and where that is set, as `[zh, en]`. */
export const REDUCED_MOTION_REASON: [string, string] = [
  '系統要求減少動態，所以這裡不會播放動畫。Windows：設定 → 協助工具 → 視覺效果 → 動畫效果；Linux：桌面協助工具中的「減少動畫」',
  'The system asks for less motion, so nothing animates here. Windows: Settings → Accessibility → Visual effects → Animation effects; Linux: Reduce animation in the desktop accessibility settings',
]
