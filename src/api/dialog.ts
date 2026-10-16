import { open } from '@tauri-apps/plugin-dialog'

/** Asks the user for one folder. Resolves `null` when the dialog is cancelled. */
export async function pickFolder(title?: string): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, title })
  return typeof picked === 'string' ? picked : null
}
