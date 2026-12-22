import { useFileDialog } from '@vueuse/core'

import { menuMessages } from '@kalka/vue'

import {
  canHoldKalkaFolder,
  chooseKalkaFolder,
  chooseNewKalkaFolder,
  folderName
} from '@/app/document/io/kalka-folder'
import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { rememberRecentFile } from '@/app/recent-files'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

import { openDesignFile, openDocuments } from './batch'
import { acceptedBy, CLAUDE_DESIGN_EXTENSION, READABLE_EXTENSIONS } from './formats'
import { openFileFromPath, openFolderFromPath, pathName } from './path'

/** The page's own file picker, whose choices open as soon as they are made. */
function browserPicker(extensions: string[], { multiple }: { multiple: boolean }) {
  const dialog = useFileDialog({ accept: acceptedBy(extensions), multiple, reset: true })
  dialog.onChange((files) => {
    const picked = Array.from(files ?? [])
    void openDocuments(
      picked.map((file) => ({ name: file.name, open: () => openDesignFile(file) }))
    )
  })
  return dialog
}

const documentPicker = browserPicker(READABLE_EXTENSIONS, { multiple: true })
const claudeDesignPicker = browserPicker([CLAUDE_DESIGN_EXTENSION], { multiple: false })

/** The desktop app's open dialog; no path when it is dismissed. */
async function choosePaths(name: string, extensions: string[], multiple: boolean) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const chosen = await open({ filters: [{ name, extensions }], multiple })
  return [chosen ?? []].flat()
}

function openPaths(paths: string[]): Promise<void> {
  return openDocuments(
    paths.map((path) => ({ name: pathName(path), open: () => openFileFromPath(path) }))
  )
}

export function chooseTauriOpenPaths(): Promise<string[]> {
  return choosePaths('Design file', READABLE_EXTENSIONS, true)
}

/** The formats Chromium's picker lists, under the types it groups them by. */
const PICKER_TYPES: FilePickerAcceptType[] = [
  {
    description: 'Design file',
    accept: {
      'application/octet-stream': ['.fig'],
      'application/json': ['.pen'],
      'text/html': ['.html', '.htm'],
      'application/xhtml+xml': ['.xhtml'],
      'text/plain': ['.pen'],
      'application/zip': ['.kalka', '.zip']
    }
  }
]

/**
 * Files picked with Chromium's picker, whose handles let the tabs save back to them; null where
 * there is no such picker, or it fails to open.
 */
async function pickHandles(): Promise<FileSystemFileHandle[] | null> {
  try {
    return (await window.showOpenFilePicker?.({ multiple: true, types: PICKER_TYPES })) ?? null
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return []
    return null
  }
}

/** File → Open: every document picked opens in a tab of its own. */
export async function openFileDialog(): Promise<void> {
  if (isTauri()) {
    await openPaths(await chooseTauriOpenPaths())
    return
  }
  const handles = await pickHandles()
  if (!handles) {
    documentPicker.open()
    return
  }
  await openDocuments(
    handles.map((handle) => ({
      name: handle.name,
      open: async () => openDesignFile(await handle.getFile(), handle)
    }))
  )
}

/**
 * Imports a Claude Design project from the `.zip` it exports to. The desktop app opens an
 * unpacked project's folder through Open Folder.
 */
export async function importClaudeDesignDialog(): Promise<void> {
  if (!isTauri()) {
    claudeDesignPicker.open()
    return
  }
  await openPaths(await choosePaths('Claude Design project', [CLAUDE_DESIGN_EXTENSION], false))
}

/** A menu item's label as the title of the dialog it opens. */
function dialogTitle(item: 'openFolder' | 'saveAsFolder'): string {
  return menuMessages.get()[item].replace('…', '')
}

export async function openFolderDialog(): Promise<void> {
  if (!isTauri()) return
  const path = await chooseKalkaFolder(dialogTitle('openFolder'))
  if (path) await openDocuments([{ name: path, open: () => openFolderFromPath(path) }])
}

/** Saves the active document as a new Kalka folder the user names, and keeps it there. */
export async function saveAsFolderDialog(store: EditorStore): Promise<void> {
  if (!isTauri()) return
  const path = await chooseNewKalkaFolder(dialogTitle('saveAsFolder'), store.state.documentName)
  if (!path) return
  if (!(await canHoldKalkaFolder(path))) {
    toast.error(notificationMessages.get().folderHoldsOtherFiles({ name: folderName(path) }))
  } else if (await store.saveKalkaFolderToPath(path)) {
    rememberRecentFile(path)
  }
}
