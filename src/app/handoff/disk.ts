import { joinFolderPath } from '@/app/document/io/kalka-folder'
import { isTauri } from '@/app/tauri/env'

import { HANDOFF_DIR, type HandoffFile } from './files'

const encoder = new TextEncoder()

export function bytesOf(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? encoder.encode(content) : content
}

/** The folder a document's handoff sits in: its Kalka folder, or the folder beside its file. */
export async function handoffBase(documentPath: string | null): Promise<string | null> {
  if (!documentPath || !isTauri()) return null
  const { stat } = await import('@tauri-apps/plugin-fs')
  try {
    if ((await stat(documentPath)).isDirectory) return documentPath
  } catch {
    return null
  }
  const parent = documentPath.replace(/[\\/][^\\/]*$/, '')
  return parent && parent !== documentPath ? parent : null
}

export async function writeHandoff(base: string, files: readonly HandoffFile[]): Promise<void> {
  const { exists, mkdir, remove, writeFile } = await import('@tauri-apps/plugin-fs')
  // Screens renamed or removed since the last handoff do not linger beside the new ones.
  const screens = joinFolderPath(base, `${HANDOFF_DIR}/screens`)
  if (await exists(screens)) await remove(screens, { recursive: true })
  const folders = new Set(files.map((file) => file.path.split('/').slice(0, -1).join('/')))
  for (const folder of folders)
    if (folder) await mkdir(joinFolderPath(base, folder), { recursive: true })
  for (const file of files) await writeFile(joinFolderPath(base, file.path), bytesOf(file.content))
}

/** What the files hold on disk now, for those git has recorded as they are. */
export async function recordedContents(
  base: string,
  files: readonly HandoffFile[],
  changed: ReadonlySet<string>
): Promise<Map<string, string | Uint8Array>> {
  const { exists, readFile } = await import('@tauri-apps/plugin-fs')
  const before = new Map<string, string | Uint8Array>()
  for (const file of files) {
    const path = joinFolderPath(base, file.path)
    if (changed.has(file.path) || !(await exists(path))) continue
    const bytes = await readFile(path)
    before.set(
      file.path,
      typeof file.content === 'string' ? new TextDecoder().decode(bytes) : bytes
    )
  }
  return before
}

/** Paths of the handoff folder git lists as changed or new, relative to `base`. */
export function changedHandoffPaths(
  root: string,
  base: string,
  files: readonly { path: string }[]
) {
  const prefix = base.replace(/[\\/]+$/, '').slice(root.replace(/[\\/]+$/, '').length + 1)
  const relative = (path: string) =>
    (prefix ? path.slice(prefix.length + 1) : path).replaceAll('\\', '/')
  return new Set(files.map((file) => relative(file.path)))
}
