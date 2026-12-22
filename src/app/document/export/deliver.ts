import { pickBrowserSaveFile, supportsFileSystemAccess } from '@/app/document/io/capability'
import { downloadBlob } from '@/app/document/io/download'
import { isPickerCancelled } from '@/app/document/io/pick'
import { isTauri } from '@/app/tauri/env'

/** A kind of file, as a Save dialog names it. */
export interface FileType {
  label: string
  /** Without its dot. */
  extension: string
  mime: string
}

export interface FileToSave {
  name: string
  type: FileType
  content: string | ArrayBuffer | Uint8Array
}

export function contentBytes(content: FileToSave['content']): Uint8Array<ArrayBuffer> {
  return typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content)
}

async function saveOnDesktop({ name, type, content }: FileToSave): Promise<boolean> {
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs')
  ])
  const path = await save({
    defaultPath: name,
    filters: [{ name: type.label, extensions: [type.extension] }]
  })
  if (path) await writeFile(path, contentBytes(content))
  return path !== null
}

async function saveWithPicker({ name, type, content }: FileToSave): Promise<boolean> {
  const handle = await pickBrowserSaveFile({
    suggestedName: name,
    types: [{ description: `${type.label} file`, accept: { [type.mime]: [`.${type.extension}`] } }]
  })
  if (!handle) return false
  const file = await handle.createWritable()
  await file.write(contentBytes(content))
  await file.close()
  return true
}

/**
 * Saves a file Kalka made where the person chooses, or downloads it where the browser offers no
 * choice or cannot write there. False when they cancel.
 */
export async function deliverFile(
  file: FileToSave,
  download: typeof downloadBlob = downloadBlob
): Promise<boolean> {
  if (isTauri()) return saveOnDesktop(file)
  if (supportsFileSystemAccess()) {
    try {
      return await saveWithPicker(file)
    } catch (error) {
      if (isPickerCancelled(error)) return false
    }
  }
  download(contentBytes(file.content), file.name, file.type.mime)
  return true
}
