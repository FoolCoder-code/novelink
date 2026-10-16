const ILLEGAL = /[/\\:*?"<>|\u0000-\u001f\u007f]/g

/** Turns a project or group name into a safe folder name. Returns `''` when nothing is left. */
export function folderName(name: string): string {
  return name
    .trim()
    .replace(ILLEGAL, '-')
    .replace(/ {2,}/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
}
