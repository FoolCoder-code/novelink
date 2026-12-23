import { call } from './ipc'

/** Keeps a copy of the picture at `path` (PNG, JPEG or WebP, up to 40 MB) in the app's own folder. */
export function setBackground(path: string): Promise<void> {
  return call<void>('background_set', { path })
}

/** The picture, or null when none is set. */
export async function getBackground(): Promise<Blob | null> {
  const bytes = await call<ArrayBuffer>('background_get')
  return bytes.byteLength > 0 ? new Blob([bytes]) : null
}

export function clearBackground(): Promise<void> {
  return call<void>('background_clear')
}
