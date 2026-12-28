import { save } from '@tauri-apps/plugin-dialog'
import { call } from './ipc'

/** Column titles and source words of the CSV, in the interface language. */
export interface CsvLabels {
  handle: string
  name: string
  entryType: string
  source: string
  aliasKey: string
  alias: string
  own: string
  group: string
}

/** Opens the project folder in the system's file manager. */
export function openProjectFolder(): Promise<void> {
  return call<void>('project_open_folder')
}

/** Writes the project's entries and their aliases as CSV to `file`. */
export function exportEntries(file: string, labels: CsvLabels): Promise<void> {
  return call<void>('project_export_entries', { file, labels })
}

/** Moves the open project's folder to the system trash and closes it. */
export function trashProject(): Promise<void> {
  return call<void>('project_trash')
}

/** Asks where to save a CSV file. Resolves `null` when the dialog is cancelled. */
export async function pickCsvFile(title: string, defaultPath: string): Promise<string | null> {
  const picked = await save({ title, defaultPath, filters: [{ name: 'CSV', extensions: ['csv'] }] })
  return typeof picked === 'string' ? picked : null
}
