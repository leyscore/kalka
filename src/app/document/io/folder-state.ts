import { KALKA_PROJECT_FILE } from '@kalka/core/io/formats/kalka'

/** Each file of a folder that can change under its name, with its size and date, as one text. */
type FolderState = string

/** Each Kalka folder as this window last read or saved it. */
const known = new Map<string, FolderState>()

/** Images are named by their content: listing them tells whether they changed. */
const NAMED_BY_CONTENT = 'assets/images/'
/** Agents' instructions and a README are the person's to write; the document is not made of them. */
const DOCUMENT_FILE = /^(?:pages|design-system|fonts)\/|^[^/]+\.css$/

async function readState(
  paths: readonly string[],
  absolute: (path: string) => string
): Promise<FolderState> {
  const { stat } = await import('@tauri-apps/plugin-fs')
  const parts = await Promise.all(
    paths.map(async (path) => {
      if (path.startsWith(NAMED_BY_CONTENT)) return path
      if (path !== KALKA_PROJECT_FILE && !DOCUMENT_FILE.test(path)) return ''
      const { size, mtime } = await stat(absolute(path))
      return `${path} ${size} ${mtime?.getTime() ?? 0}`
    })
  )
  return parts
    .filter((part) => part !== '')
    .sort()
    .join('\n')
}

/** Remembers a folder as the document has it, just read from there or saved there. */
export async function rememberFolderState(
  folder: string,
  paths: readonly string[],
  absolute: (path: string) => string
): Promise<void> {
  try {
    known.set(folder, await readState(paths, absolute))
  } catch (error) {
    // The document itself was read or saved: only later changes go unseen.
    known.delete(folder)
    console.warn('[Document] Could not note the state of the folder', error)
  }
}

/** Whether something else, such as git, changed the folder since this window read or saved it. */
export async function folderStateChanged(
  folder: string,
  list: () => Promise<readonly string[]>,
  absolute: (path: string) => string
): Promise<boolean> {
  const before = known.get(folder)
  if (before === undefined) return false
  try {
    return (await readState(await list(), absolute)) !== before
  } catch {
    // The folder, or a file it listed, went while it was looked at.
    return true
  }
}
