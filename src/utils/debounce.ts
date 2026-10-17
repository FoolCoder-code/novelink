/** Runs `fn` once, `delay` ms after the last call. `flush` runs a pending call now. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, delay: number) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: A | null = null
  const flush = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (pending === null) return
    const args = pending
    pending = null
    fn(...args)
  }
  const call = (...args: A) => {
    pending = args
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(flush, delay)
  }
  return { call, flush }
}
