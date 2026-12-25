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
import { openNewProject } from '@/app/project/plan/new'
import { rememberRecentFile } from '@/app/recent-files'
import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

import { openDesignFile, openDesignFileBatch } from './batch'
import { acceptedBy, CLAUDE_DESIGN_EXTENSION, READABLE_EXTENSIONS } from './formats'
import { holdsProject, openFileFromPath, openFolderFromPath, pathName } from './path'

/** The page's own file picker, whose choices open as soon as they are made. */
function browserPicker(extensions: string[], { multiple }: { multiple: boolean }) {
  const dialog = useFileDialog({ accept: acceptedBy(extensions), multiple, reset: true })
  dialog.onChange((files) => {
    if (files)
      void openDesignFileBatch(
        files,
        ({ name }) => name,
        (file) => openDesignFile(file)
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
    await openDesignFileBatch(await chooseTauriOpenPaths(), pathName, openFileFromPath)
    return
  }
  const handles = await pickHandles()
  if (!handles) {
    documentPicker.open()
    return
  }
  await openDesignFileBatch(
    handles,
    ({ name }) => name,
    async (handle) => openDesignFile(await handle.getFile(), handle)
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
  const paths = await choosePaths('Claude Design project', [CLAUDE_DESIGN_EXTENSION], false)
  await openDesignFileBatch(paths, pathName, openFileFromPath)
}

/** A menu item's label as the title of the dialog it opens. */
function dialogTitle(item: 'openFolder' | 'saveAsFolder'): string {
  return menuMessages.get()[item].replace('…', '')
}

/** File → Open Folder: the project in the folder picked, or the offer to begin one. */
export async function openFolderDialog(): Promise<void> {
  if (!isTauri()) return
  const path = await chooseKalkaFolder(dialogTitle('openFolder'))
  if (!path) return
  // A folder of code, or an empty one, has no design to read: a project can begin with its name.
  if (await holdsProject(path))
    await openDesignFileBatch([path], (item) => item, openFolderFromPath)
  else openNewProject(path)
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
